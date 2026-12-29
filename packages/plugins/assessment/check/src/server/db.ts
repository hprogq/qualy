import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'
import { type Finding, NOTHING_YET, type Part } from '../finding.ts'
import type { Reading } from '../reading.ts'

// The tables, as queries. A decision and a look are never rewritten: what
// changes is which of them is the last one.

export const db = Db.scope([...entities] as const)

const jsonb = <T>(value: T) => sql<T>`${JSON.stringify(value)}::jsonb`
const texts = (values: readonly string[]) => sql<string[]>`${[...values]}::text[]`

// ---------------------------------------------------------------------------
// what was decided
// ---------------------------------------------------------------------------

export interface PolicyRow {
  readonly enabled: boolean
  /** the other rounds a claim is held against, besides its own; null where it is held against none */
  readonly repeats: readonly string[] | null
  readonly changedAt: Date
}

/** what was last decided for a round, up to a moment where one is named */
export const policyOf = (tenantId: string, batchId: string, until?: Date) =>
  db
    .query((k) =>
      k
        .selectFrom('CheckPolicy')
        .select(['enabled', 'repeats', 'repeatRounds', 'changedAt'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .$if(until !== undefined, (q) => q.where('changedAt', '<=', until!))
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): PolicyRow | null =>
        row
          ? {
              enabled: row.enabled,
              repeats: row.repeats ? row.repeatRounds : null,
              changedAt: new Date(row.changedAt),
            }
          : null,
      ),
    )

export const writePolicy = ({
  repeats,
  ...row
}: PolicyRow & {
  readonly tenantId: string
  readonly batchId: string
  readonly changedBy: string
}) =>
  db.query((k) =>
    k
      .insertInto('CheckPolicy')
      .values({
        ...row,
        repeats: repeats !== null,
        repeatRounds: sql<string[]>`${[...(repeats ?? [])]}::uuid[]`,
      })
      .execute(),
  )

/** whether any of these rounds has it now */
export const anyEnabled = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed(false)
    : db
        .query((k) =>
          k
            .selectFrom('CheckPolicy')
            .distinctOn('batchId')
            .select('enabled')
            .where('tenantId', '=', tenantId)
            .where('batchId', 'in', [...batchIds])
            .orderBy('batchId')
            .orderBy('id', 'desc')
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.some(({ enabled }) => enabled)))

// ---------------------------------------------------------------------------
// looks at claims
// ---------------------------------------------------------------------------

export interface CheckRow {
  readonly id: string
  readonly batchId: string
  readonly instanceId: string
  readonly subjectUserId: string
  readonly state: 'working' | 'ready' | 'failed'
  readonly material: string
  readonly basis: string
  readonly words: string
  readonly beside: string
  readonly finding: Finding
}

const CHECK = [
  'id',
  'batchId',
  'instanceId',
  'subjectUserId',
  'state',
  'material',
  'basis',
  'words',
  'beside',
  'finding',
] as const

/** the ones among these rounds that a finished look speaks for */
export const looked = (tenantId: string, instanceIds: readonly string[]) =>
  instanceIds.length === 0
    ? Effect.succeed<readonly string[]>([])
    : db
        .query((k) =>
          k
            .selectFrom('ReviewCheck')
            .select('instanceId')
            .where('tenantId', '=', tenantId)
            .where('instanceId', 'in', [...instanceIds])
            .where('state', '=', 'ready')
            .where('setAsideAt', 'is', null)
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map(({ instanceId }) => instanceId)))

/** how many claims of a batch were looked at, by what came of it */
export const looksIn = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewCheck')
        .select(['state', (eb) => eb.fn.countAll<string>().as('many')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('setAsideAt', 'is', null)
        .groupBy('state')
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map(({ state, many }) => [state, Number(many)]))))

/** the look that speaks for a round now */
export const standingCheck = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewCheck')
        .select(CHECK)
        .where('tenantId', '=', tenantId)
        .where('instanceId', '=', instanceId)
        .where('setAsideAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): CheckRow | null =>
        row
          ? {
              ...row,
              state: row.state as CheckRow['state'],
              // one from before something was looked for has nothing of it
              finding: { ...NOTHING_YET, ...row.finding },
            }
          : null,
      ),
    )

/** what it speaks for no longer: of one round, of one person in a batch, of a batch, or of a tenant */
export const setAside = (
  of: {
    readonly tenantId: string
    readonly batchId?: string
    readonly userId?: string
    readonly instanceId?: string
  },
  at: Date,
) =>
  db.query((k) =>
    k
      .updateTable('ReviewCheck')
      .set({ setAsideAt: at })
      .where('tenantId', '=', of.tenantId)
      .where('setAsideAt', 'is', null)
      .$if(of.batchId !== undefined, (q) => q.where('batchId', '=', of.batchId!))
      .$if(of.userId !== undefined, (q) => q.where('subjectUserId', '=', of.userId!))
      .$if(of.instanceId !== undefined, (q) => q.where('instanceId', '=', of.instanceId!))
      .returning('batchId')
      .execute(),
  )

export const beginCheck = ({
  finding,
  ...row
}: {
  readonly tenantId: string
  readonly batchId: string
  readonly entryId: string
  readonly instanceId: string
  readonly subjectUserId: string
  readonly material: string
  readonly basis: string
  readonly words: string
  readonly beside: string
  readonly finding: Finding
  readonly startedAt: Date
}) =>
  db
    .query((k) =>
      k
        .insertInto('ReviewCheck')
        .values({ ...row, state: 'working', finding: jsonb(finding) })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ id }) => id))

/**
 * One more part of what was found, put beside the others: they are answered
 * side by side, and none of them writes over another. False once the look was
 * set aside, which is where it ends.
 */
export const addToFinding = (
  tenantId: string,
  checkId: string,
  found: Partial<Omit<Finding, 'done'>>,
  part: Part | null,
) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewCheck')
        .set((eb) => ({
          finding: sql<Finding>`${eb.ref('finding')} || ${JSON.stringify(found)}::jsonb || jsonb_build_object('done',
            (select coalesce(jsonb_agg(distinct one), '[]') from jsonb_array_elements_text(
              ${eb.ref('finding')} -> 'done' || ${JSON.stringify(part === null ? [] : [part])}::jsonb) as part(one)))`,
        }))
        .where('tenantId', '=', tenantId)
        .where('id', '=', checkId)
        .where('setAsideAt', 'is', null)
        .returning('id')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const endCheck = (
  tenantId: string,
  which: { readonly checkId: string } | { readonly instanceId: string },
  how: {
    readonly state: 'ready' | 'failed'
    readonly reason: string | null
    readonly finishedAt: Date
  },
) =>
  db.query((k) =>
    k
      .updateTable('ReviewCheck')
      .set(how)
      .where('tenantId', '=', tenantId)
      .where('state', '=', 'working')
      .where('setAsideAt', 'is', null)
      .$if('checkId' in which, (q) => q.where('id', '=', 'checkId' in which ? which.checkId : ''))
      .$if('instanceId' in which, (q) =>
        q.where('instanceId', '=', 'instanceId' in which ? which.instanceId : ''),
      )
      .returning('batchId')
      .executeTakeFirst(),
  )

// ---------------------------------------------------------------------------
// what was read and asked
// ---------------------------------------------------------------------------

/** the pages of these files that were read already, by `file page` */
export const readingsOf = (tenantId: string, attachmentIds: readonly string[], prompt: string) =>
  attachmentIds.length === 0
    ? Effect.succeed(new Map<string, Reading>())
    : db
        .query((k) =>
          k
            .selectFrom('MaterialReading')
            .select(['attachmentId', 'page', 'reading'])
            .where('tenantId', '=', tenantId)
            .where('attachmentId', 'in', [...attachmentIds])
            .where('prompt', '=', prompt)
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map<string, Reading>(
                rows.map(({ attachmentId, page, reading }) => [`${attachmentId} ${page}`, reading]),
              ),
          ),
        )

export const keepReading = ({
  reading,
  ...row
}: {
  readonly tenantId: string
  readonly attachmentId: string
  readonly page: number
  readonly prompt: string
  readonly reading: Reading
  readonly readAt: Date
}) =>
  db.query((k) =>
    k
      .insertInto('MaterialReading')
      .values({ ...row, reading: jsonb(reading) })
      // two claims with one file, read side by side: the first is as good
      .onConflict((c) => c.columns(['tenantId', 'attachmentId', 'page', 'prompt']).doNothing())
      .execute(),
  )

export const keepExchange = ({
  pictures,
  ...row
}: {
  readonly tenantId: string
  readonly checkId: string
  readonly callId: string
  readonly step: string
  readonly prompt: string
  readonly asked: string
  readonly pictures: readonly string[]
  readonly answered: string
  readonly at: Date
}) =>
  db.query((k) =>
    k
      .insertInto('CheckExchange')
      .values({ ...row, pictures: texts(pictures) })
      .execute(),
  )

// ---------------------------------------------------------------------------
// three years
// ---------------------------------------------------------------------------

/** whatever is older than a moment, as much of each table as one statement is to take; how much that was */
export const dropBefore = (cutoff: Date, limit: number) =>
  Effect.gen(function* () {
    const gone = [
      yield* db.query((k) =>
        k
          .deleteFrom('CheckExchange')
          .where('id', 'in', (eb) =>
            eb.selectFrom('CheckExchange').select('id').where('at', '<', cutoff).limit(limit),
          )
          .executeTakeFirst(),
      ),
      yield* db.query((k) =>
        k
          .deleteFrom('ReviewCheck')
          .where('id', 'in', (eb) =>
            eb.selectFrom('ReviewCheck').select('id').where('startedAt', '<', cutoff).limit(limit),
          )
          .executeTakeFirst(),
      ),
      yield* db.query((k) =>
        k
          .deleteFrom('MaterialReading')
          .where('id', 'in', (eb) =>
            eb.selectFrom('MaterialReading').select('id').where('readAt', '<', cutoff).limit(limit),
          )
          .executeTakeFirst(),
      ),
      yield* db.query((k) =>
        k
          .deleteFrom('CheckChoice')
          .where('id', 'in', (eb) =>
            eb.selectFrom('CheckChoice').select('id').where('madeAt', '<', cutoff).limit(limit),
          )
          .executeTakeFirst(),
      ),
    ]
    return gone.map(({ numDeletedRows }) => Number(numDeletedRows))
  })
