import { Clock, Effect } from 'effect'

// How often a model may be asked, where its provider counts by the minute.
//
// Counted by this process alone. Two of them side by side may still be told
// to wait, which every caller handles; what this saves is the hundred refusals
// a full queue would earn in the first seconds of a busy evening.

const MINUTE = 60_000

/** what is left to whoever is there and waits: a fifth of the minute */
export const BACKGROUND_SHARE = 0.8

export interface Pace {
  /** counts a call that is not to be held up */
  readonly note: Effect.Effect<void>
  /** counts a call as soon as there is room for it in the last minute */
  readonly take: Effect.Effect<void>
}

export const makePace = (perMinute: number): Pace => {
  const room = Math.max(1, Math.floor(perMinute * BACKGROUND_SHARE))
  const sent: number[] = []
  const forget = (now: number) => {
    while (sent.length > 0 && sent[0]! <= now - MINUTE) sent.shift()
  }
  return {
    note: Effect.map(Clock.currentTimeMillis, (now) => {
      forget(now)
      sent.push(now)
    }),
    take: Effect.gen(function* () {
      for (;;) {
        const now = yield* Clock.currentTimeMillis
        forget(now)
        if (sent.length < room) {
          sent.push(now)
          return
        }
        yield* Effect.sleep(sent[sent.length - room]! + MINUTE - now)
      }
    }),
  }
}

/** a model whose provider names no limit is asked as often as there are places for a call */
export const noPace: Pace = { note: Effect.void, take: Effect.void }
