import { Clock, Duration, Effect, Layer, Schedule } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import { dropReplaced } from './db.ts'

// What somebody said before what they say now is kept for three years from
// the day they changed it, and not much longer.

const YEARS = 3
const AT_ONCE = 1_000

/** the moment before which nothing that was replaced is kept, as of `now` */
export const keptSince = (now: number): Date => {
  const since = new Date(now)
  since.setUTCFullYear(since.getUTCFullYear() - YEARS)
  return since
}

/** drops them a little at a time: safe to stop halfway and to begin again */
export const dropExpired = Effect.fn('Agreements.dropExpired')(function* () {
  const since = keptSince(yield* Clock.currentTimeMillis)
  let dropped = 0
  for (;;) {
    const gone = yield* dropReplaced(since, AT_ONCE)
    dropped += gone
    if (gone < AT_ONCE) return dropped
  }
})

export const keepingLayer: Layer.Layer<never, never, Orm> = Layer.effectDiscard(
  dropExpired().pipe(
    Effect.tap((dropped) =>
      dropped > 0 ? Effect.logInfo(`dropped ${dropped} replaced answers`) : Effect.void,
    ),
    Effect.catchCause((cause) => Effect.logWarning('dropping replaced answers failed', cause)),
    Effect.repeat(Schedule.spaced(Duration.hours(24))),
    Effect.forkScoped,
  ),
)
