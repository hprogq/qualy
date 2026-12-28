import { Duration, Schema, type Effect } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'

// What a plugin says about work it leaves for later, and what it is told when
// the time has come.

/** a kind of work, or a reason: letters, digits and hyphens, with dots between */
export const CODE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/

/**
 * How soon, among what waits. Somebody looking at the very thing comes before
 * somebody who will soon, and both before the rest.
 */
export const PRIORITY = { now: 0, soon: 1, usual: 2, spare: 3 } as const
export type Priority = keyof typeof PRIORITY

export interface NewTask {
  readonly tenantId: string
  readonly kind: string
  readonly subject: string
  readonly priority?: Priority
  /** how long it is to rest first: something being edited settles before it is worked on */
  readonly after?: Duration.Input
}

export interface Task {
  readonly id: string
  readonly tenantId: string
  readonly kind: string
  readonly subject: string
  /** which try this is, from 1 */
  readonly attempt: number
  /** whether nothing is tried again after this one */
  readonly last: boolean
  /**
   * Whether the work is still this run's, asked in the transaction that writes
   * its outcome. A process that stood still past its lease finds out here that
   * another has taken over, and writes nothing.
   */
  readonly held: Effect.Effect<boolean, QueryFailed, Orm>
}

/**
 * It came to nothing this time.
 *
 * Tried again after a while, unless it is `final`: what cannot come out
 * differently is not worth another try.
 */
export class TaskFailed extends Schema.TaggedError<TaskFailed>()('TaskFailed', {
  reason: Schema.String,
  final: Schema.optional(Schema.Boolean),
}) {}

/**
 * It cannot be done now, and nothing is wrong with it: a service asked for
 * patience, an allowance is used up. Taken up again no sooner than said, and
 * not counted as a try.
 */
export class TaskPostponed extends Schema.TaggedError<TaskPostponed>()('TaskPostponed', {
  reason: Schema.String,
  seconds: Schema.Number,
}) {}

export interface TaskHandler<R> {
  readonly kind: string
  /** how many of this kind one process works on at once */
  readonly concurrency: number
  /** how long one try may take; one that takes longer is broken off, and has failed */
  readonly timeout: Duration.Input
  /**
   * Does the work, from what is there now. It may be begun again after having
   * been done in part, or even whole: a process can die between the last thing
   * it did and saying so.
   */
  readonly run: (task: Task) => Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, R>
  /**
   * Told once nothing is tried again, in the transaction that puts that on
   * record, so what the work was for can say it will not come.
   */
  readonly onGivenUp?: (
    task: Pick<Task, 'id' | 'tenantId' | 'kind' | 'subject'>,
    reason: string,
  ) => Effect.Effect<void, QueryFailed, R>
}

/** how one piece of work stands; one that was done, or never asked for, has no standing */
export type TaskStanding = 'waiting' | 'running' | 'failed'
