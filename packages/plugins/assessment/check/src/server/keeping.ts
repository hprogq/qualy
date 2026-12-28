import { Clock, Duration, Effect, Layer, Schedule } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import { dropBefore } from './db.ts'

// Three years of all of it, and not a day more than it takes to notice
// (assessment-design §32.130 ③).

const YEARS = 3
const AT_ONCE = 1_000

/** the moment before which nothing is kept, as of `now` */
export const keptSince = (now: number): Date => {
  const since = new Date(now)
  since.setUTCFullYear(since.getUTCFullYear() - YEARS)
  return since
}

/** drops what is older, a little at a time: safe to stop halfway and to begin again */
export const dropExpired = Effect.fn('Check.dropExpired')(function* () {
  const since = keptSince(yield* Clock.currentTimeMillis)
  let dropped = 0
  for (;;) {
    const gone = yield* dropBefore(since, AT_ONCE)
    dropped += gone.reduce((sum, one) => sum + one, 0)
    if (gone.every((one) => one < AT_ONCE)) return dropped
  }
})

export const keepingLayer: Layer.Layer<never, never, Orm> = Layer.effectDiscard(
  dropExpired().pipe(
    Effect.tap((dropped) =>
      dropped > 0 ? Effect.logInfo(`dropped ${dropped} expired records of checks`) : Effect.void,
    ),
    Effect.catchCause((cause) => Effect.logWarning('dropping expired checks failed', cause)),
    Effect.repeat(Schedule.spaced(Duration.hours(24))),
    Effect.forkScoped,
  ),
)
