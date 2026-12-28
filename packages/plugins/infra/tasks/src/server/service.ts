import { Clock, Context, Duration, Effect, Layer, type Scope } from 'effect'
import { pgNotify, type Orm, type QueryFailed } from '@qualy/plugin-database/server'
import { dropWaiting, hurryTasks, insertTasks, standingOf } from './db.ts'
import {
  CODE,
  PRIORITY,
  type NewTask,
  type Priority,
  type TaskHandler,
  type TaskStanding,
} from './task.ts'

// Work left for later, from the side of whoever leaves it and whoever does it.
//
// Leaving it is one row, on the connection of the transaction that made it
// necessary: either both are there or neither is. That is the whole reason
// the queue is a table of this database and not a service beside it.

/** told whenever work is put on record or moved forward, with its kind */
export const CHANNEL = 'qualy_background_tasks'

/** a handler with what it needs already bound to it */
export type BoundHandler = TaskHandler<Orm>

export class Tasks extends Context.Service<
  Tasks,
  {
    /**
     * Puts work on record, inside the caller's transaction where there is one.
     * The same work already waiting is joined, not repeated; work of that name
     * being done right now is done once more afterwards.
     */
    readonly enqueue: (tasks: NewTask | readonly NewTask[]) => Effect.Effect<void, QueryFailed, Orm>
    /** brings waiting work forward: somebody has come to look at it */
    readonly hurry: (
      kind: string,
      subjects: readonly string[],
      priority: Priority,
    ) => Effect.Effect<void, QueryFailed, Orm>
    /** takes back work not yet begun; what is being done finds out by looking */
    readonly withdraw: (
      kind: string,
      subjects: readonly string[],
    ) => Effect.Effect<void, QueryFailed, Orm>
    /** the ones among these that are not done: waiting, being done, or given up */
    readonly standing: (
      kind: string,
      subjects: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, TaskStanding>, QueryFailed, Orm>
    /**
     * Offers to do a kind of work, for as long as the registering layer lives.
     * Nothing is begun before the whole assembly stands.
     */
    readonly handle: <R>(handler: TaskHandler<R>) => Effect.Effect<void, never, R | Scope.Scope>
    readonly handlers: Effect.Effect<readonly BoundHandler[]>
  }
>()('@qualy/plugin-tasks/Tasks') {}

const misuse = (message: string) => Effect.die(new Error(`Tasks: ${message}`))

/**
 * Puts work on record; the service's own `enqueue`, for whoever has a
 * connection and nothing else: what follows another plugin's transaction is
 * put together before any service is.
 */
export const enqueue = Effect.fn('Tasks.enqueue')(function* (given: NewTask | readonly NewTask[]) {
  const tasks = Array.isArray(given) ? (given as readonly NewTask[]) : [given as NewTask]
  if (tasks.length === 0) return
  for (const { kind, subject } of tasks) {
    if (!CODE.test(kind) || kind.length > 63) return yield* misuse(`"${kind}" names no kind`)
    if (subject === '' || subject.length > 127) {
      return yield* misuse(`${kind} is about ${subject.length} letters`)
    }
  }
  const now = yield* Clock.currentTimeMillis
  // one statement may not touch a row twice, so what is said twice is said once
  const once = new Map(
    tasks.map((task) => [
      `${task.kind} ${task.subject}`,
      {
        tenantId: task.tenantId,
        kind: task.kind,
        subject: task.subject,
        priority: PRIORITY[task.priority ?? 'usual'],
        dueAt: new Date(now + Duration.toMillis(Duration.fromInputUnsafe(task.after ?? 0))),
      },
    ]),
  )
  yield* insertTasks([...once.values()], new Date(now))
  for (const kind of new Set(tasks.map((task) => task.kind))) yield* pgNotify(CHANNEL, kind)
})

export const tasksLayer: Layer.Layer<Tasks> = Layer.sync(Tasks, () => {
  const handlers = new Map<string, BoundHandler>()
  return Tasks.of({
    enqueue,
    hurry: Effect.fn('Tasks.hurry')(function* (kind, subjects, priority) {
      if (subjects.length === 0) return
      const now = new Date(yield* Clock.currentTimeMillis)
      yield* hurryTasks({ kind, subjects, priority: PRIORITY[priority], now })
      yield* pgNotify(CHANNEL, kind)
    }),
    withdraw: Effect.fn('Tasks.withdraw')(function* (kind, subjects) {
      if (subjects.length > 0) yield* dropWaiting(kind, subjects)
    }),
    standing: Effect.fn('Tasks.standing')(function* (kind, subjects) {
      return subjects.length === 0 ? new Map() : yield* standingOf(kind, subjects)
    }),
    handle: <R>(handler: TaskHandler<R>) =>
      Effect.gen(function* () {
        if (!CODE.test(handler.kind) || handler.kind.length > 63) {
          return yield* misuse(`"${handler.kind}" names no kind`)
        }
        const context = yield* Effect.context<R>()
        const { kind, concurrency, timeout, run, onGivenUp } = handler
        // what it needs is bound here; what only the runner has stays to be given
        const given = <A, E>(effect: Effect.Effect<A, E, R>) =>
          Effect.provideContext(effect, context) as Effect.Effect<A, E, never>
        const bound: BoundHandler = {
          kind,
          concurrency,
          timeout,
          run: (task) => given(run(task)),
          ...(onGivenUp && { onGivenUp: (task, reason) => given(onGivenUp(task, reason)) }),
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            if (handlers.has(bound.kind)) throw new Error(`${bound.kind} is handled twice`)
            handlers.set(bound.kind, bound)
          }),
          () => Effect.sync(() => handlers.delete(bound.kind)),
        )
      }),
    handlers: Effect.sync(() => [...handlers.values()]),
  })
})
