import { randomUUID } from 'node:crypto'
import { Deferred, Duration, Effect, Exit, Layer, Ref, type Scope } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { transaction, type DatabaseNotifications, type Orm } from '@qualy/plugin-database/server'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
  type TestContext,
} from '@qualy/plugin-database/testkit'
import { entities } from '../src/db/entities.ts'
import { claimTasks, nextInstant, overview, sweepTasks } from '../src/server/db.ts'
import { LEASE, RETRY_AFTER, restUntil, TRIES } from '../src/server/runner.ts'
import { Tasks, tasksLayer } from '../src/server/service.ts'
import { TaskFailed, TaskPostponed, type Task, type TaskHandler } from '../src/server/task.ts'
import { worker } from '../src/testkit.ts'

// Work left for later, against a real table: what is asked for twice is done
// once, what is asked for in a transaction that fails is not done at all, and
// what one process began another finishes.

const tenantId = randomUUID()

interface Row {
  readonly subject: string
  readonly state: string
  readonly attempts: number
  readonly reason: string | null
}

const table = runSql<Row>(
  sql`select subject, state, attempts, reason from background_tasks order by created_at, id`,
).pipe(Effect.map(({ rows }) => rows))

describe.runIf(postgresAvailable)('background tasks', () => {
  let context: TestContext
  beforeAll(async () => {
    context = await createTestContext('background-tasks')
  })
  afterAll(() => context?.dispose())

  type Has = Orm | DatabaseNotifications | Tasks | Scope.Scope
  /** a clean table and the real clock, unless the test moves its own */
  const on = async <A, E>(effect: Effect.Effect<A, E, Has>) => {
    const exit = await Effect.runPromiseExit(
      Effect.scoped(
        runSql(sql`delete from background_tasks`).pipe(
          Effect.andThen(effect),
          Effect.provide(
            tasksLayer.pipe(
              Layer.provideMerge(databaseFor(context.url, { entities: [...entities] })),
            ),
          ),
        ),
      ) as Effect.Effect<A, unknown>,
    )
    if (Exit.isFailure(exit)) throw new Error(String(exit.cause), { cause: exit.cause })
    return exit.value
  }

  const leave = (...subjects: readonly string[]) =>
    Effect.flatMap(Tasks, (tasks) =>
      tasks.enqueue(subjects.map((subject) => ({ tenantId, kind: 'letters.send', subject }))),
    )

  const offer = <R>(
    run: TaskHandler<R>['run'],
    over: Partial<Omit<TaskHandler<R>, 'kind' | 'run'>> = {},
  ) =>
    Effect.flatMap(Tasks, (tasks) =>
      tasks.handle({ kind: 'letters.send', concurrency: 2, timeout: '10 seconds', run, ...over }),
    )

  const until = <E, R>(what: string, holds: Effect.Effect<boolean, E, R>) =>
    Effect.gen(function* () {
      // as long as a machine with every other suite on it may take
      for (let n = 0; n < 2_000; n++) {
        if (yield* holds) return
        yield* Effect.promise(() => new Promise((next) => setTimeout(next, 10)))
      }
      return yield* Effect.die(new Error(`never happened: ${what}`))
    })

  it('is on record exactly when the transaction that asked for it is', () =>
    on(
      Effect.gen(function* () {
        yield* Effect.exit(transaction(leave('lost').pipe(Effect.andThen(Effect.fail('no')))))
        expect(yield* table).toEqual([])
        yield* transaction(leave('kept'))
        expect(yield* table).toMatchObject([{ subject: 'kept', state: 'waiting' }])
      }),
    ))

  it('is asked for once however often it is asked for before it is begun, and sooner if asked so', () =>
    on(
      Effect.gen(function* () {
        const tasks = yield* Tasks
        const ask = (over: { priority?: 'now' | 'spare'; after?: Duration.Input }) =>
          tasks.enqueue({ tenantId, kind: 'letters.send', subject: 'a', ...over })
        yield* ask({ after: '1 hour', priority: 'spare' })
        yield* ask({ after: '2 hours', priority: 'now' })
        yield* leave('a', 'a')
        const { rows } = yield* runSql<{ priority: number; due: boolean }>(
          sql`select priority, due_at <= now() + interval '1 second' as due from background_tasks`,
        )
        expect(rows).toEqual([{ priority: 0, due: true }])
      }),
    ))

  it('is done as soon as it is asked for, a few at a time', () =>
    on(
      Effect.gen(function* () {
        const at = yield* Ref.make(0)
        const most = yield* Ref.make(0)
        const seen = yield* Ref.make<readonly Task[]>([])
        yield* offer((task) =>
          Effect.gen(function* () {
            const now = yield* Ref.updateAndGet(at, (n) => n + 1)
            yield* Ref.update(most, (n) => Math.max(n, now))
            yield* Effect.sleep('20 millis')
            yield* Ref.update(seen, (all) => [...all, task])
            yield* Ref.update(at, (n) => n - 1)
          }),
        )
        yield* worker
        const started = Date.now()
        yield* leave('a', 'b', 'c', 'd', 'e')
        yield* until(
          'five done',
          Effect.map(table, (rows) => rows.every((r) => r.state === 'done')),
        )
        // told about them, and not found by looking every half a minute
        expect(Date.now() - started).toBeLessThan(5000)
        expect(yield* Ref.get(most)).toBe(2)
        expect((yield* Ref.get(seen)).map((task) => task.subject).toSorted()).toEqual([...'abcde'])
        expect((yield* Ref.get(seen)).every((task) => task.attempt === 1 && !task.last)).toBe(true)
      }),
    ))

  it('takes the urgent first, and is not begun a second time while it is being done', () =>
    on(
      Effect.gen(function* () {
        const tasks = yield* Tasks
        const gate = yield* Deferred.make<void>()
        const order = yield* Ref.make<readonly string[]>([])
        yield* leave('usual', 'hurried')
        yield* tasks.hurry('letters.send', ['hurried'], 'now')
        yield* offer(
          (task) =>
            Ref.update(order, (all) => [...all, task.subject]).pipe(
              Effect.andThen(Deferred.await(gate)),
            ),
          { concurrency: 1 },
        )
        yield* worker
        yield* until(
          'begun',
          Effect.map(Ref.get(order), (all) => all.length === 1),
        )
        // asked for again while it is being done: once more, afterwards
        yield* leave('hurried')
        expect((yield* table).filter((row) => row.subject === 'hurried')).toMatchObject([
          { state: 'running' },
          { state: 'waiting' },
        ])
        expect(yield* tasks.standing('letters.send', ['hurried', 'usual', 'never'])).toEqual(
          new Map([
            ['hurried', 'waiting'],
            ['usual', 'waiting'],
          ]),
        )
        yield* Deferred.succeed(gate, undefined)
        yield* until(
          'all done',
          Effect.map(table, (rows) => rows.every((r) => r.state === 'done')),
        )
        expect((yield* Ref.get(order)).toSorted()).toEqual(['hurried', 'hurried', 'usual'])
        expect((yield* Ref.get(order))[0]).toBe('hurried')
      }),
    ))

  it('is tried again later each time, and given up after the last', () =>
    on(
      Effect.gen(function* () {
        const tries = yield* Ref.make<readonly Task[]>([])
        const told = yield* Ref.make<readonly string[]>([])
        yield* offer(
          (task) =>
            Ref.update(tries, (all) => [...all, task]).pipe(
              Effect.andThen(new TaskFailed({ reason: 'no-stamps' })),
            ),
          { onGivenUp: (task, reason) => Ref.set(told, [`${task.subject} ${reason}`]) },
        )
        yield* leave('a')
        yield* worker
        for (const [n, wait] of RETRY_AFTER.entries()) {
          yield* until(
            `try ${n + 1}`,
            Effect.map(table, ([row]) => row?.state === 'waiting' && row.attempts === n + 1),
          )
          const { rows } = yield* runSql<{ seconds: number }>(
            sql`select round(extract(epoch from due_at - now()))::int as seconds from background_tasks`,
          )
          expect(Math.abs(rows[0]!.seconds - Duration.toSeconds(wait))).toBeLessThanOrEqual(2)
          expect(yield* Ref.get(told)).toEqual([])
          yield* Effect.flatMap(Tasks, (tasks) => tasks.hurry('letters.send', ['a'], 'now'))
        }
        yield* until(
          'given up',
          Effect.map(table, ([row]) => row?.state === 'failed'),
        )
        expect(yield* table).toEqual([
          { subject: 'a', state: 'failed', attempts: TRIES, reason: 'no-stamps' },
        ])
        expect((yield* Ref.get(tries)).map((task) => task.last)).toEqual([
          false,
          false,
          false,
          true,
        ])
        expect(yield* Ref.get(told)).toEqual(['a no-stamps'])
        const tasks = yield* Tasks
        expect(yield* tasks.standing('letters.send', ['a'])).toEqual(new Map([['a', 'failed']]))
        // somebody asks once more: from the beginning
        yield* leave('a')
        expect(yield* tasks.standing('letters.send', ['a'])).toEqual(new Map([['a', 'waiting']]))
      }),
    ))

  it('is not tried again when it cannot come out differently, nor counted when it only has to wait', () =>
    on(
      Effect.gen(function* () {
        yield* offer((task) =>
          task.subject === 'wrong'
            ? Effect.fail(new TaskFailed({ reason: 'no-address', final: true }))
            : task.subject === 'broken'
              ? Effect.die(new Error('a defect'))
              : Effect.fail(new TaskPostponed({ reason: 'post-office-closed', seconds: 60 })),
        )
        yield* leave('wrong', 'later', 'broken')
        yield* worker
        yield* until(
          'all looked at',
          Effect.map(table, (rows) => rows.every((row) => row.reason !== null)),
        )
        expect(yield* table).toEqual([
          { subject: 'wrong', state: 'failed', attempts: 1, reason: 'no-address' },
          { subject: 'later', state: 'waiting', attempts: 0, reason: 'post-office-closed' },
          { subject: 'broken', state: 'waiting', attempts: 1, reason: 'defect' },
        ])
      }),
    ))

  it('is broken off when it takes too long', () =>
    on(
      Effect.gen(function* () {
        yield* offer(() => Effect.never, { timeout: '50 millis' })
        yield* leave('a')
        yield* worker
        yield* until(
          'timed out',
          Effect.map(table, ([row]) => row?.reason === 'timeout'),
        )
        expect(yield* table).toMatchObject([{ state: 'waiting', attempts: 1 }])
      }),
    ))

  it('is let go of when the process stops, for the next one to begin at once', () =>
    on(
      Effect.gen(function* () {
        const begun = yield* Deferred.make<void>()
        yield* offer(() => Deferred.succeed(begun, undefined).pipe(Effect.andThen(Effect.never)))
        yield* leave('a')
        yield* Effect.scoped(worker.pipe(Effect.andThen(Deferred.await(begun))))
        expect(yield* table).toEqual([
          { subject: 'a', state: 'waiting', attempts: 0, reason: null },
        ])
      }),
    ))

  it('is taken over from a process that is gone, which then writes nothing more', () =>
    on(
      Effect.gen(function* () {
        yield* leave('a')
        const now = new Date()
        const until = new Date(now.getTime() + Duration.toMillis(LEASE))
        const [first] = yield* claimTasks({ kind: 'letters.send', limit: 5, now, until })
        expect(yield* claimTasks({ kind: 'letters.send', limit: 5, now, until })).toEqual([])
        // nobody was heard of again
        const later = new Date(until.getTime() + 1)
        const [second] = yield* claimTasks({
          kind: 'letters.send',
          limit: 5,
          now: later,
          until: new Date(later.getTime() + 60_000),
        })
        expect(second).toMatchObject({ id: first!.id, attempts: 2, lease: first!.lease + 1 })
        // the same work asked for since is the one that counts
        yield* leave('a')
        const last = new Date(later.getTime() + 60_001)
        const third = yield* claimTasks({
          kind: 'letters.send',
          limit: 5,
          now: last,
          until: new Date(last.getTime() + 60_000),
        })
        expect(third).toHaveLength(1)
        expect(third[0]!.id).not.toBe(first!.id)
        yield* sweepTasks({ now: last, doneBefore: now, failedBefore: now })
        expect(yield* table).toMatchObject([{ subject: 'a', state: 'running', attempts: 1 }])
      }),
    ))

  it('tells the run whether the work is still its own', () =>
    on(
      Effect.gen(function* () {
        const kept = yield* Ref.make<readonly boolean[]>([])
        yield* offer((task) =>
          Effect.gen(function* () {
            const before = yield* transaction(task.held)
            yield* runSql(sql`update background_tasks set lease = lease + 1`)
            const after = yield* transaction(task.held)
            yield* Ref.set(kept, [before, after])
          }),
        )
        yield* leave('a')
        yield* worker
        yield* until(
          'asked',
          Effect.map(Ref.get(kept), (all) => all.length === 2),
        )
        expect(yield* Ref.get(kept)).toEqual([true, false])
        // and what it says it did changes nothing that is not its own
        expect(yield* table).toMatchObject([{ state: 'running' }])
      }),
    ))

  it('may be withdrawn before it is begun, and is cleared away once it says nothing', () =>
    on(
      Effect.gen(function* () {
        const tasks = yield* Tasks
        yield* leave('a', 'b')
        yield* tasks.withdraw('letters.send', ['a'])
        expect((yield* table).map((row) => row.subject)).toEqual(['b'])
        yield* offer(() => Effect.void)
        yield* worker
        yield* until(
          'done',
          Effect.map(table, ([row]) => row?.state === 'done'),
        )
        const now = new Date()
        yield* sweepTasks({ now, doneBefore: new Date(now.getTime() - 60_000), failedBefore: now })
        expect(yield* table).toHaveLength(1)
        yield* sweepTasks({ now, doneBefore: new Date(now.getTime() + 60_000), failedBefore: now })
        expect(yield* table).toEqual([])
      }),
    ))

  it('says what waits, for how long, and why it came to nothing', () =>
    on(
      Effect.gen(function* () {
        yield* leave('a', 'b')
        yield* Effect.flatMap(Tasks, (tasks) =>
          tasks.enqueue({ tenantId, kind: 'letters.print', subject: 'c', after: '1 hour' }),
        )
        yield* runSql(
          sql`update background_tasks set reason = 'no-stamps', due_at = now() - interval '5 minutes' where subject = 'a'`,
        )
        expect(yield* overview(new Date())).toEqual([
          {
            kind: 'letters.print',
            waiting: 1,
            held: 0,
            due: 0,
            running: 0,
            failed: 0,
            behind: 0,
            reasons: [],
          },
          {
            kind: 'letters.send',
            waiting: 2,
            held: 0,
            due: 2,
            running: 0,
            failed: 0,
            behind: expect.closeTo(300, -1),
            reasons: [{ reason: 'no-stamps', count: 1 }],
          },
        ])
      }),
    ))

  it('waits for an institution that is closed or whose time is over, and is done once it is open', () =>
    on(
      Effect.gen(function* () {
        const institution = (slug: string) =>
          Effect.map(
            runSql<{ id: string }>(
              sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`,
            ),
            ({ rows }) => rows[0]!.id,
          )
        const [open, shut, lapsed] = yield* Effect.all([
          institution('open'),
          institution('shut'),
          institution('lapsed'),
        ])
        yield* runSql(sql`update tenants set enabled = false where id = ${shut}`)
        yield* runSql(
          sql`update tenants set expires_at = now() - interval '1 second' where id = ${lapsed}`,
        )
        const tasks = yield* Tasks
        for (const [id, subject] of [
          [open, 'of the open one'],
          [shut, 'of the closed one'],
          [lapsed, 'of the lapsed one'],
          // an institution there is none of has nothing to wait for
          [tenantId, 'of nobody'],
        ] as const)
          yield* tasks.enqueue({ tenantId: id, kind: 'letters.send', subject })
        const done = yield* Ref.make<readonly string[]>([])
        yield* offer((task) => Ref.update(done, (all) => [...all, task.subject]))
        yield* worker
        yield* until(
          'the others are done',
          Effect.map(Ref.get(done), (all) => all.length === 2),
        )
        expect((yield* Ref.get(done)).toSorted()).toEqual(['of nobody', 'of the open one'])
        const now = new Date()
        const [all] = yield* overview(now)
        expect(all).toMatchObject({ waiting: 2, held: 2, due: 0, behind: 0 })
        const [one] = yield* overview(now, shut)
        expect(one).toMatchObject({ waiting: 1, held: 1, due: 0 })
        // the loop has nothing to come back for until one of them is open
        expect(yield* nextInstant('letters.send', now)).toBeNull()

        yield* runSql(sql`update tenants set enabled = true where id = ${shut}`)
        const [claimed] = yield* claimTasks({
          kind: 'letters.send',
          limit: 5,
          now: new Date(),
          until: new Date(Date.now() + 60_000),
        })
        // and it is known whose it is, by the name a log is read by
        expect(claimed).toMatchObject({ subject: 'of the closed one', tenant: 'shut' })
      }),
    ))

  it('refuses two that offer the same, and a kind nobody could name', () =>
    on(
      Effect.gen(function* () {
        yield* offer(() => Effect.void)
        expect(String(yield* Effect.exit(offer(() => Effect.void)))).toContain('handled twice')
        const tasks = yield* Tasks
        const odd = tasks.enqueue({ tenantId, kind: 'Letters!', subject: 'a' })
        expect(String(yield* Effect.exit(odd))).toContain('names no kind')
      }),
    ))
})

describe('how long a loop rests', () => {
  it('is until something is due, and never long', () => {
    const now = 1_000_000
    expect(Duration.toSeconds(restUntil(null, now))).toBe(30)
    expect(Duration.toMillis(restUntil(new Date(now + 2000), now))).toBe(2050)
    expect(Duration.toSeconds(restUntil(new Date(now + 3_600_000), now))).toBe(30)
    // due and not taken: the same subject is being worked on somewhere
    expect(Duration.toSeconds(restUntil(new Date(now - 1), now))).toBe(5)
  })
})
