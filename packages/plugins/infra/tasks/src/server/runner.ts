import {
  Cause,
  Clock,
  Duration,
  Effect,
  Exit,
  FiberSet,
  Layer,
  Option,
  Queue,
  Schedule,
  Schema,
  Stream,
} from 'effect'
import { Assembled } from '@qualy/api-kit/assembled'
import {
  DatabaseNotifications,
  transaction,
  withDatabase,
  type Orm,
  type QueryFailed,
} from '@qualy/plugin-database/server'
import { DURATION_BOUNDARIES, boundedDurationHistogram } from '@qualy/telemetry/metrics'
import {
  claimTasks,
  finishTask,
  holdsLease,
  nextInstant,
  overview,
  putBack,
  renewLease,
  sweepTasks,
  type TaskRow,
} from './db.ts'
import { CHANNEL, Tasks, type BoundHandler } from './service.ts'
import { TaskFailed, TaskPostponed, type Task } from './task.ts'

// Who does the work: each kind has a loop of its own, which takes as much as
// it may work on at once, and rests until something of its kind is due.
//
// A claim is a lease and not a lock. Nothing in the database is held while a
// model reads a page for half a minute; the claim is renewed while the work
// goes on, and one whose process is gone runs out and is taken by the next.
// So any number of processes may do this side by side - the two of a rolling
// deployment do - and work outlives the one that began it.

/** how long a claim stands without a word from whoever made it */
export const LEASE = Duration.minutes(2)
/** three words within a lease, so one that is lost costs nothing */
export const RENEW = Duration.seconds(40)

/** how long after each failed try the next is made; as many tries as that, and the first */
export const RETRY_AFTER = [
  Duration.seconds(30),
  Duration.minutes(2),
  Duration.minutes(10),
] as const
export const TRIES = RETRY_AFTER.length + 1

/**
 * The longest a loop rests.
 *
 * A net and not the mechanism: what is put on record says so, and what is due
 * later has an instant to aim at. This catches a word that got lost and work
 * blocked by the same subject in another process.
 */
export const REST = Duration.seconds(30)
/** how soon it looks again when something is due and could not be taken */
const LOOK_AGAIN = Duration.seconds(5)

export const SWEEP = Duration.minutes(10)
const KEEP_DONE = Duration.days(1)
const KEEP_FAILED = Duration.days(30)
/** work this long overdue is worth a line in the log */
const BEHIND_SECONDS = 15 * 60

/** another process has the work now, or it was taken away */
class TaskLost extends Schema.TaggedError<TaskLost>()('TaskLost', {}) {}

const before = (now: number, age: Duration.Duration) => new Date(now - Duration.toMillis(age))
const after = (now: number, wait: Duration.Duration) => new Date(now + Duration.toMillis(wait))

/** how long a loop rests, from when there may be something for it */
export const restUntil = (next: Date | null, now: number): Duration.Duration => {
  if (next === null) return REST
  const until = next.getTime() - now
  return until <= 0
    ? LOOK_AGAIN
    : Duration.min(Duration.sum(Duration.millis(until), Duration.millis(50)), REST)
}

const OUTCOMES = ['done', 'again', 'postponed', 'given-up', 'lost', 'released'] as const
type Outcome = (typeof OUTCOMES)[number]

/** what a try that ended so is put on record as */
const verdictOf = (
  exit: Exit.Exit<void, TaskFailed | TaskPostponed | QueryFailed | TaskLost>,
  last: boolean,
):
  | { readonly outcome: 'done' | 'lost' | 'released' }
  | { readonly outcome: 'postponed'; readonly reason: string; readonly seconds: number }
  | { readonly outcome: 'again' | 'given-up'; readonly reason: string } => {
  if (Exit.isSuccess(exit)) return { outcome: 'done' }
  const failure = Option.getOrUndefined(Exit.findErrorOption(exit))
  if (failure === undefined && Cause.hasInterruptsOnly(exit.cause)) return { outcome: 'released' }
  if (failure?._tag === 'TaskLost') return { outcome: 'lost' }
  if (failure?._tag === 'TaskPostponed') {
    return { outcome: 'postponed', reason: failure.reason, seconds: failure.seconds }
  }
  const [reason, final] =
    failure === undefined
      ? ['defect', false]
      : failure._tag === 'TaskFailed'
        ? [failure.reason, failure.final === true]
        : ['database', false]
  return { outcome: final || last ? 'given-up' : 'again', reason }
}

/**
 * Everything that is done here, until the scope closes.
 *
 * What is under way then is let go of rather than left to run out: a new
 * process takes it up at once, and the try does not count.
 */
export const work = Effect.gen(function* () {
  const { handlers } = yield* Tasks
  const notifications = yield* DatabaseNotifications
  const kinds = yield* handlers
  if (kinds.length === 0) return yield* Effect.never
  const duration = boundedDurationHistogram(
    'qualy.task.run.duration',
    { kind: kinds.map(({ kind }) => kind) as [string, ...string[]], outcome: OUTCOMES },
    [...DURATION_BOUNDARIES, 30, 60, 120, 300],
  )
  const wakes = new Map<string, Queue.Queue<void>>()
  for (const { kind } of kinds) wakes.set(kind, yield* Queue.sliding<void>(1))

  const giveUp = (handler: BoundHandler, row: TaskRow, reason: string, now: number) =>
    transaction(
      Effect.gen(function* () {
        if (!(yield* finishTask(row, 'failed', new Date(now), reason))) return
        yield* handler.onGivenUp?.(row, reason) ?? Effect.void
      }),
    )

  /** one try, from the claim to what became of it */
  const attempt = Effect.fnUntraced(function* (handler: BoundHandler, row: TaskRow) {
    const started = yield* Clock.currentTimeMillis
    const task: Task = {
      id: row.id,
      tenantId: row.tenantId,
      kind: row.kind,
      subject: row.subject,
      attempt: row.attempts,
      last: row.attempts >= TRIES,
      held: holdsLease(row),
    }
    const renewing = Effect.gen(function* () {
      yield* Effect.sleep(RENEW)
      const now = yield* Clock.currentTimeMillis
      if (!(yield* renewLease(row, after(now, LEASE)))) return yield* new TaskLost()
    }).pipe(Effect.forever)
    const file = Effect.fnUntraced(function* (
      exit: Exit.Exit<void, TaskFailed | TaskPostponed | QueryFailed | TaskLost>,
    ) {
      const now = yield* Clock.currentTimeMillis
      const verdict = verdictOf(exit, task.last)
      if (Exit.isFailure(exit) && Cause.hasDies(exit.cause)) {
        yield* Effect.logError('background task broke', exit.cause)
      }
      switch (verdict.outcome) {
        case 'done':
          yield* finishTask(row, 'done', new Date(now), null)
          break
        case 'again':
          yield* putBack(row, {
            dueAt: after(now, RETRY_AFTER[task.attempt - 1] ?? RETRY_AFTER.at(-1)!),
            reason: verdict.reason,
            counted: true,
          })
          break
        case 'postponed':
          yield* putBack(row, {
            dueAt: after(now, Duration.seconds(Math.max(1, verdict.seconds))),
            reason: verdict.reason,
            counted: false,
          })
          break
        case 'given-up':
          yield* giveUp(handler, row, verdict.reason, now)
          yield* Effect.logWarning('background task given up', {
            reason: verdict.reason,
            tries: task.attempt,
          })
          break
        case 'released':
          yield* putBack(row, { dueAt: new Date(now), reason: null, counted: false })
          break
        case 'lost':
          yield* Effect.logWarning('background task was taken over by another process')
      }
      yield* duration(
        { kind: row.kind, outcome: verdict.outcome satisfies Outcome },
        (now - started) / 1000,
      )
    })
    yield* Effect.raceFirst(
      handler.run(task).pipe(
        Effect.timeoutOrElse({
          duration: handler.timeout,
          orElse: () => new TaskFailed({ reason: 'timeout' }),
        }),
      ),
      renewing,
    ).pipe(
      Effect.onExit((exit) =>
        file(exit).pipe(
          // what cannot be put on record runs out by itself, and is taken again
          Effect.catchCause((cause) =>
            Effect.logWarning('could not put on record what became of a background task', cause),
          ),
        ),
      ),
      Effect.catchCause(() => Effect.void),
      Effect.annotateLogs({ task: row.id, kind: row.kind, tenant: row.tenant }),
      Effect.withSpan('Tasks.attempt', {
        attributes: { kind: row.kind, attempt: row.attempts, 'qualy.tenant': row.tenant },
      }),
    )
  })

  const loop = Effect.fnUntraced(function* (handler: BoundHandler) {
    const wake = wakes.get(handler.kind)!
    const running = yield* FiberSet.make<void, never>()
    let out = 0
    const once = Effect.gen(function* () {
      const free = handler.concurrency - out
      const now = yield* Clock.currentTimeMillis
      const taken =
        free < 1
          ? []
          : yield* claimTasks({
              kind: handler.kind,
              limit: free,
              now: new Date(now),
              until: after(now, LEASE),
            })
      for (const row of taken) {
        out += 1
        const settled = Effect.suspend(() => {
          out -= 1
          return Queue.offer(wake, undefined)
        })
        // a process that died on its last try left it running and unspoken for
        const effect =
          row.attempts > TRIES
            ? giveUp(handler, row, 'abandoned', now).pipe(
                Effect.catchCause((cause) =>
                  Effect.logWarning('could not give up a background task', cause),
                ),
              )
            : attempt(handler, row)
        yield* FiberSet.run(running, Effect.ensuring(effect, settled))
      }
      if (out >= handler.concurrency) return yield* Queue.take(wake)
      const then = yield* Clock.currentTimeMillis
      const next = yield* nextInstant(handler.kind, new Date(then))
      yield* Effect.raceFirst(Effect.sleep(restUntil(next, then)), Queue.take(wake))
    })
    return yield* once.pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.logWarning(`could not look for ${handler.kind}; looking again soon`, cause).pipe(
              Effect.andThen(Effect.sleep(LOOK_AGAIN)),
            ),
      ),
      Effect.forever,
    )
  })

  // a word lost while nobody was listening is made up for by looking, as soon
  // as somebody is
  const lookAtAll = Effect.forEach([...wakes.values()], (wake) => Queue.offer(wake, undefined), {
    discard: true,
  })
  const listening = notifications.listen(CHANNEL, lookAtAll).pipe(
    Stream.runForEach((kind) => {
      const wake = wakes.get(kind)
      return wake ? Queue.offer(wake, undefined) : Effect.void
    }),
    Effect.catchCause((cause) =>
      Effect.logWarning('not told about new background tasks; looking for them instead', cause),
    ),
    Effect.andThen(Effect.sleep(LOOK_AGAIN)),
    Effect.forever,
  )

  const sweep = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* sweepTasks({
      now: new Date(now),
      doneBefore: before(now, KEEP_DONE),
      failedBefore: before(now, KEEP_FAILED),
    })
    for (const kind of yield* overview(new Date(now))) {
      if (kind.behind > BEHIND_SECONDS) {
        yield* Effect.logWarning('background tasks are behind', {
          kind: kind.kind,
          due: kind.due,
          longestSeconds: kind.behind,
          handled: wakes.has(kind.kind),
        })
      }
    }
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning('background task sweep failed', cause)),
    Effect.repeat(Schedule.spaced(SWEEP)),
  )

  return yield* Effect.all(
    [listening, sweep, ...kinds.map((handler) => Effect.scoped(loop(handler)))],
    {
      concurrency: 'unbounded',
      discard: true,
    },
  ).pipe(Effect.andThen(Effect.never))
})

/**
 * Begun at the assembly barrier: by then every plugin has said what it does,
 * and none of it runs before the rest of the assembly stands.
 */
export const runnerLayer: Layer.Layer<
  never,
  never,
  Tasks | Orm | DatabaseNotifications | Assembled
> = Layer.effectDiscard(
  Effect.gen(function* () {
    const scope = yield* Effect.scope
    const assembled = yield* Assembled
    const withDb = yield* withDatabase
    const working = withDb(work).pipe(
      Effect.provideService(Tasks, yield* Tasks),
      Effect.provideService(DatabaseNotifications, yield* DatabaseNotifications),
    )
    yield* assembled.register({
      name: 'tasks/runner',
      run: Effect.asVoid(Effect.forkIn(working, scope)),
    })
  }),
)
