import { Effect } from 'effect'
import { sql, type Expression } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { constraintOf } from '@qualy/plugin-database/server/constraints'
import { entities } from '../db/entities.ts'
import type { TaskStanding } from './task.ts'

// The table of work, as queries. Instants come in as parameters: when a lease
// runs out and when a try is due are decided on one clock, and a suite moves it.

export const db = Db.scope([...entities] as const)

/**
 * Whether the institution the work is for is closed, or its time is over.
 *
 * Nothing is done for it then, and nothing is lost: what waits is taken up
 * once it is open again. Work for no institution there is goes on, and finds
 * out by looking that there is nothing left to do.
 */
const closed = (tenantId: Expression<unknown>, now: Date) =>
  sql<boolean>`exists (
    select 1 from tenants t
     where t.id = ${tenantId} and (not t.enabled or t.expires_at <= ${now}::timestamptz)
  )`

export interface TaskRow {
  readonly id: string
  readonly tenantId: string
  /** the slug of whose it is, which is what a log is read by; the id where there is none */
  readonly tenant: string
  readonly kind: string
  readonly subject: string
  readonly attempts: number
  readonly lease: number
}

const instant = (value: unknown): Date | null => (value == null ? null : new Date(value as Date))

/**
 * Puts work on record. What already waits under the same name is that work:
 * it keeps its place unless this asks for it sooner, and starts its tries
 * afresh, because whoever asks again has reason to.
 */
export const insertTasks = (
  tasks: readonly {
    tenantId: string
    kind: string
    subject: string
    priority: number
    dueAt: Date
  }[],
  now: Date,
) =>
  db.query((k) =>
    k
      .insertInto('BackgroundTask')
      .values(tasks.map((task) => ({ ...task, createdAt: now })))
      .onConflict((c) =>
        c
          .columns(['kind', 'subject'])
          // spelled out: a predicate with a parameter matches no partial index
          .where(sql<boolean>`state = 'waiting'`)
          .doUpdateSet({
            priority: sql<number>`least(background_tasks.priority, excluded.priority)`,
            dueAt: sql<Date>`least(background_tasks.due_at, excluded.due_at)`,
            attempts: 0,
            reason: null,
          }),
      )
      .execute(),
  )

/**
 * Takes work that is due, or whose process is gone.
 *
 * One thing at a time about one subject: what is being worked on is not begun
 * a second time beside it, and what a lost process left behind steps back for
 * the same work asked for again since.
 *
 * Picked in a step of its own rather than in a condition of the update: a
 * planner may run a condition once per row, and each time it would pick more.
 */
export const claimTasks = (input: { kind: string; limit: number; now: Date; until: Date }) =>
  db
    .query((k) =>
      k
        .with(
          (w) => w('picked').materialized(),
          (q) =>
            q
              .selectFrom('BackgroundTask as ready')
              .select('ready.id')
              .where('ready.kind', '=', input.kind)
              .where((w) => w.not(closed(w.ref('ready.tenantId'), input.now)))
              .where((w) =>
                w.or([
                  w.and([w('ready.state', '=', 'waiting'), w('ready.dueAt', '<=', input.now)]),
                  w.and([w('ready.state', '=', 'running'), w('ready.leaseUntil', '<', input.now)]),
                ]),
              )
              .where((w) =>
                w.not(
                  w.exists(
                    w
                      .selectFrom('BackgroundTask as other')
                      .select(sql<number>`1`.as('one'))
                      .whereRef('other.kind', '=', 'ready.kind')
                      .whereRef('other.subject', '=', 'ready.subject')
                      .whereRef('other.id', '<>', 'ready.id')
                      .where((o) =>
                        o.or([
                          o.and([
                            o('other.state', '=', 'running'),
                            o('other.leaseUntil', '>=', input.now),
                          ]),
                          o.and([
                            o('other.state', '=', 'waiting'),
                            o('ready.state', '=', 'running'),
                          ]),
                        ]),
                      ),
                  ),
                ),
              )
              .orderBy('ready.priority')
              .orderBy('ready.dueAt')
              .orderBy('ready.id')
              .limit(input.limit)
              .forUpdate()
              .skipLocked(),
        )
        .updateTable('BackgroundTask')
        .set((eb) => ({
          state: 'running',
          leaseUntil: input.until,
          lease: eb('lease', '+', 1),
          attempts: eb('attempts', '+', 1),
          startedAt: input.now,
        }))
        .where('id', 'in', (eb) => eb.selectFrom('picked').select('picked.id'))
        .returning((eb) => [
          'id',
          'tenantId',
          'kind',
          'subject',
          'attempts',
          'lease',
          sql<string | null>`(select t.slug from tenants t where t.id = ${eb.ref('tenantId')})`.as(
            'slug',
          ),
        ])
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): TaskRow => ({
          id: String(row.id),
          tenantId: String(row.tenantId),
          tenant: row.slug ?? String(row.tenantId),
          kind: row.kind,
          subject: row.subject,
          attempts: Number(row.attempts),
          lease: Number(row.lease),
        })),
      ),
    )

type Held = Pick<TaskRow, 'id' | 'lease'>

/** keeps a claim; false once it is somebody else's */
export const renewLease = (task: Held, until: Date) =>
  db
    .query((k) =>
      k
        .updateTable('BackgroundTask')
        .set({ leaseUntil: until })
        .where('id', '=', task.id)
        .where('lease', '=', task.lease)
        .where('state', '=', 'running')
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

/** whether a claim still stands, held so until the surrounding transaction ends */
export const holdsLease = (task: Held) =>
  db
    .query((k) =>
      k
        .selectFrom('BackgroundTask')
        .select('id')
        .where('id', '=', task.id)
        .where('lease', '=', task.lease)
        .where('state', '=', 'running')
        .forNoKeyUpdate()
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

/** ends it, done or given up; false when it was no longer this claim's to end */
export const finishTask = (
  task: Held,
  state: 'done' | 'failed',
  now: Date,
  reason: string | null,
) =>
  db
    .query((k) =>
      k
        .updateTable('BackgroundTask')
        .set({ state, leaseUntil: null, finishedAt: now, reason })
        .where('id', '=', task.id)
        .where('lease', '=', task.lease)
        .where('state', '=', 'running')
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

const dropHeld = (task: Held) =>
  db.query((k) =>
    k
      .deleteFrom('BackgroundTask')
      .where('id', '=', task.id)
      .where('lease', '=', task.lease)
      .where('state', '=', 'running')
      .execute(),
  )

/**
 * Lets go of it, for a later try.
 *
 * Asked for again in the meantime, it already waits under the same name; then
 * this row has nothing left to say, and goes.
 */
export const putBack = (
  task: Held,
  next: { dueAt: Date; reason: string | null; counted: boolean },
): Effect.Effect<void, QueryFailed, Orm> =>
  db
    .query((k) =>
      k
        .updateTable('BackgroundTask')
        .set((eb) => ({
          state: 'waiting',
          leaseUntil: null,
          dueAt: next.dueAt,
          reason: next.reason,
          ...(next.counted ? {} : { attempts: eb('attempts', '-', 1) }),
        }))
        .where('id', '=', task.id)
        .where('lease', '=', task.lease)
        .where('state', '=', 'running')
        .execute(),
    )
    .pipe(
      Effect.catchTag('QueryFailed', (failure) =>
        constraintOf(failure) === 'uq_background_tasks_waiting'
          ? dropHeld(task)
          : Effect.fail(failure),
      ),
      Effect.asVoid,
    )

/** when there may next be something to take of a kind; null when nothing is on record */
export const nextInstant = (kind: string, now: Date) =>
  db
    .query((k) =>
      k
        .selectFrom('BackgroundTask')
        .select(
          sql<Date | null>`min(case when state = 'waiting' then due_at else lease_until end)`.as(
            'at',
          ),
        )
        .where('kind', '=', kind)
        .where((w) => w.or([w('state', '=', 'waiting'), w('state', '=', 'running')]))
        .where((w) => w.not(closed(w.ref('tenantId'), now)))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => instant(row?.at)))

/** moves what waits forward: nearer the front, and due at once */
export const hurryTasks = (input: {
  kind: string
  subjects: readonly string[]
  priority: number
  now: Date
}) =>
  db.query((k) =>
    k
      .updateTable('BackgroundTask')
      .set({
        priority: sql<number>`least(priority, ${input.priority}::smallint)`,
        dueAt: sql<Date>`least(due_at, ${input.now}::timestamptz)`,
      })
      .where('kind', '=', input.kind)
      .where('subject', 'in', input.subjects as string[])
      .where('state', '=', 'waiting')
      .execute(),
  )

/** takes back what has not been begun */
export const dropWaiting = (kind: string, subjects: readonly string[]) =>
  db.query((k) =>
    k
      .deleteFrom('BackgroundTask')
      .where('kind', '=', kind)
      .where('subject', 'in', subjects as string[])
      .where('state', '=', 'waiting')
      .execute(),
  )

/** how each of these stands; the newest row about a subject speaks for it */
export const standingOf = (kind: string, subjects: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('BackgroundTask')
        .distinctOn('subject')
        .select(['subject', 'state'])
        .where('kind', '=', kind)
        .where('subject', 'in', subjects as string[])
        .orderBy('subject')
        .orderBy('id', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows) =>
          new Map(
            rows.flatMap(({ subject, state }) =>
              state === 'done' ? [] : [[subject, state as TaskStanding] as const],
            ),
          ),
      ),
    )

/**
 * Clears away what no longer says anything: what was done or given up long
 * enough ago, and what a lost process left behind once the same work was
 * asked for again.
 */
export const sweepTasks = (input: { now: Date; doneBefore: Date; failedBefore: Date }) =>
  db
    .query((k) =>
      k
        .deleteFrom('BackgroundTask')
        .where('id', 'in', (eb) =>
          eb
            .selectFrom('BackgroundTask as old')
            .select('old.id')
            .where((w) =>
              w.or([
                w.and([w('old.state', '=', 'done'), w('old.finishedAt', '<', input.doneBefore)]),
                w.and([
                  w('old.state', '=', 'failed'),
                  w('old.finishedAt', '<', input.failedBefore),
                ]),
                w.and([
                  w('old.state', '=', 'running'),
                  w('old.leaseUntil', '<', input.now),
                  w.exists(
                    w
                      .selectFrom('BackgroundTask as since')
                      .select(sql<number>`1`.as('one'))
                      .whereRef('since.kind', '=', 'old.kind')
                      .whereRef('since.subject', '=', 'old.subject')
                      .whereRef('since.id', '>', 'old.id'),
                  ),
                ]),
              ]),
            ),
        )
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length))

export interface KindStanding {
  readonly kind: string
  readonly waiting: number
  /** of those, the ones that wait for their institution to be open again */
  readonly held: number
  /** and the others whose time has come */
  readonly due: number
  readonly running: number
  readonly failed: number
  /** how long the one longest due has been so, in seconds */
  readonly behind: number
  /** why it last came to nothing, and how often, most often first */
  readonly reasons: readonly { readonly reason: string; readonly count: number }[]
}

/** what every kind of work looks like now, in all institutions or in one */
export const overview = (now: Date, tenantId?: string) =>
  Effect.gen(function* () {
    const held = sql<boolean>`state = 'waiting' and ${closed(sql.ref('tenant_id'), now)}`
    const due = sql<boolean>`state = 'waiting' and due_at <= ${now} and not ${closed(sql.ref('tenant_id'), now)}`
    const kinds = yield* db.query((k) =>
      k
        .selectFrom('BackgroundTask')
        .select([
          'kind',
          sql<number>`count(*) filter (where state = 'waiting')::int`.as('waiting'),
          sql<number>`count(*) filter (where ${held})::int`.as('held'),
          sql<number>`count(*) filter (where ${due})::int`.as('due'),
          sql<number>`count(*) filter (where state = 'running')::int`.as('running'),
          sql<number>`count(*) filter (where state = 'failed')::int`.as('failed'),
          sql<number>`coalesce(extract(epoch from ${now}::timestamptz - min(due_at) filter (where ${due})), 0)::int`.as(
            'behind',
          ),
        ])
        .$if(tenantId !== undefined, (q) => q.where('tenantId', '=', tenantId!))
        .groupBy('kind')
        .orderBy('kind')
        .execute(),
    )
    const reasons = yield* db.query((k) =>
      k
        .selectFrom('BackgroundTask')
        .select(['kind', 'reason', sql<number>`count(*)::int`.as('count')])
        .where('reason', 'is not', null)
        .where('state', '<>', 'done')
        .$if(tenantId !== undefined, (q) => q.where('tenantId', '=', tenantId!))
        .groupBy(['kind', 'reason'])
        .orderBy('count', 'desc')
        .orderBy('reason')
        .execute(),
    )
    return kinds.map((kind): KindStanding => ({
      ...kind,
      reasons: reasons.flatMap((row) =>
        row.kind === kind.kind ? [{ reason: row.reason!, count: row.count }] : [],
      ),
    }))
  })
