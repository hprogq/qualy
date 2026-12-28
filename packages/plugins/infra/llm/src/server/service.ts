import { Clock, Context, Duration, Effect, Layer, Schedule, Semaphore, type Stream } from 'effect'
import type { Response, Tool } from 'effect/ai'
import type { HttpClient } from 'effect/http'
import type { Orm } from '@qualy/plugin-database/server'
import type { LlmError } from '../errors.ts'
import {
  makeBackground,
  type Answered,
  type Embedded,
  type EmbedRequest,
  type GenerateObjectRequest,
  type GenerateObjectResult,
  type GenerateTextRequest,
  type RankRequest,
} from './background.ts'
import { makeCalls } from './calls.ts'
import { LlmConfig } from './config.ts'
import { purgeExpiredCalls, writeOffAbandoned } from './db.ts'
import type { LlmFeatures } from './features.ts'
import { makeOutflow, noOutflowLimit } from './pace.ts'
import { buildReaches } from './providers.ts'
import type { Ranked } from './rerank.ts'
import { makeTurn, type TurnRequest } from './turn.ts'

export { RUN_REF } from './calls.ts'
export type {
  AskedFor,
  Answered,
  Embedded,
  EmbedRequest,
  GenerateObjectRequest,
  GenerateObjectResult,
  GenerateTextRequest,
  RankRequest,
} from './background.ts'
export type { Ranked } from './rerank.ts'
export type { TurnRequest } from './turn.ts'

// The one way a plugin reaches a model.
//
// A conversation's turns are made for somebody who is there, a background
// ability's questions for an institution. Both go through the same gates
// before anything leaves the process - has the institution opened this, under
// the terms that hold now, is there a model this deployment may use for it,
// may that model receive this kind of data here, and is there budget - and
// every call is written down before it is made, so one that never comes back
// is still accounted for.
//
// The order is the point. A call first waits for a place among the calls
// this process lets run at once, and only then reads what is open and
// reserves its budget, in one short transaction, and sends at once. So a call
// that queued while the institution closed its ability finds out before it
// sends, and a reservation is never older than the request it pays for.
// Nothing is held open while the model works: the reservation commits before
// the request leaves, and the settlement is its own statement afterwards.
export interface LlmService {
  readonly streamTurn: (
    request: TurnRequest,
  ) => Stream.Stream<
    Response.StreamPart<Record<string, Tool.Any>, 'deferred'>,
    LlmError,
    Orm | LlmFeatures
  >
  /** asks once for an ability with nobody there, and answers in the shape it wants */
  readonly generateObject: <A, I extends Record<string, unknown>, R>(
    request: GenerateObjectRequest<A, I, R>,
  ) => Effect.Effect<GenerateObjectResult<A>, LlmError, Orm | LlmFeatures | R>
  /** the same, for an answer in words */
  readonly generateText: (
    request: GenerateTextRequest,
  ) => Effect.Effect<Answered<string>, LlmError, Orm | LlmFeatures>
  /** where texts stand among all others, for finding what means the same in other words */
  readonly embed: (request: EmbedRequest) => Effect.Effect<Embedded, LlmError, Orm | LlmFeatures>
  /** passages in the order in which they answer a question, the best first */
  readonly rank: (
    request: RankRequest,
  ) => Effect.Effect<readonly Ranked[], LlmError, Orm | LlmFeatures>
}

export class Llm extends Context.Service<Llm, LlmService>()('@qualy/plugin-llm/Llm') {}

export const make = Effect.fn('Llm.make')(function* () {
  const settings = yield* LlmConfig
  const reaches = yield* buildReaches(settings)
  const calls = makeCalls(settings)
  const waited = yield* Semaphore.make(settings.concurrency)
  const background = yield* Semaphore.make(settings.backgroundConcurrency)
  return Llm.of({
    streamTurn: makeTurn({ settings, calls, reaches, waited }),
    ...makeBackground({
      settings,
      calls,
      reaches,
      lanes: { waited, background },
      uploads:
        settings.backgroundUploadBytes === null
          ? noOutflowLimit
          : makeOutflow(settings.backgroundUploadBytes),
    }),
  })
})

/**
 * Writes off calls left reserved by a process that stopped mid-call.
 *
 * A reservation is made only once a call holds its place and is about to
 * send, so its age is the age of the request. Twice the timeout and a minute
 * is long after any call could still be in flight, so a slow answer is never
 * written off while it is on its way; one that somehow is still gets to
 * replace the write-off with what it really cost.
 */
export const sweepAbandoned = Effect.fn('Llm.sweepAbandoned')(function* () {
  const settings = yield* LlmConfig
  const now = yield* Clock.currentTimeMillis
  return yield* writeOffAbandoned({
    reservedBefore: new Date(now - 2 * settings.timeoutMs - 60_000),
    now: new Date(now),
  })
})

/** how long a settled call stays on record: three years from its settlement */
export const LEDGER_RETENTION_YEARS = 3

/** the settlement instant before which a call's record has expired, as of `now` */
export const ledgerCutoff = (now: number): Date => {
  const cutoff = new Date(now)
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - LEDGER_RETENTION_YEARS)
  return cutoff
}

/**
 * Deletes the calls whose record has expired, a batch at a time until none
 * is left. Safe to run again or to stop halfway: each batch is its own
 * statement and the next run picks up where this one stopped. Needs no key,
 * no model and nothing opened, because none of them decide how long the
 * record of a call is kept.
 */
export const purgeExpired = Effect.fn('Llm.purgeExpired')(function* (
  options: { readonly batch?: number; readonly maxBatches?: number } = {},
) {
  const now = yield* Clock.currentTimeMillis
  const settledBefore = ledgerCutoff(now)
  const limit = options.batch ?? 1000
  let total = 0
  for (let batch = 0; batch < (options.maxBatches ?? 100); batch++) {
    const deleted = yield* purgeExpiredCalls({ settledBefore, limit })
    total += deleted
    if (deleted < limit) break
  }
  return total
})

export const serviceLayer: Layer.Layer<Llm, never, LlmConfig | HttpClient.HttpClient> =
  Layer.effect(Llm, make())

/** the sweep and the retention purge, every ten minutes while the server runs */
export const sweepLayer: Layer.Layer<never, never, LlmConfig | Orm> = Layer.effectDiscard(
  Effect.gen(function* () {
    const written = yield* sweepAbandoned()
    if (written > 0) yield* Effect.logInfo(`wrote off ${written} abandoned model calls`)
    const purged = yield* purgeExpired()
    if (purged > 0) yield* Effect.logInfo(`deleted ${purged} expired model call records`)
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning('model call sweep failed', cause)),
    Effect.repeat(Schedule.spaced(Duration.minutes(10))),
    Effect.forkScoped,
  ),
)
