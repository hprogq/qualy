import { Clock, Effect } from 'effect'
import type {
  BatchNotFound,
  MomentRefused,
  ScoringUnavailable,
} from '@qualy/plugin-assessment/errors'
import type {
  RoundCounts,
  ScoringRuntimeCatalog,
  StageWindow,
} from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { comparisonOf } from '../compare.ts'
import type { Services } from './common.ts'
import { sideAt } from './sides.ts'

// Choosing the moment a publication is taken of: how much was being reviewed
// all the while, what would count at one moment, and how many results have
// moved since then.

/** as many moments as the round is looked at from its beginning until now */
const STEPS = 37

export interface Choosing {
  /** null while the round has not begun, and there is nothing to choose from */
  readonly span: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly from: number
      readonly to: number
      readonly timezone: string
      readonly stages: readonly StageWindow[]
      readonly steps: readonly { readonly at: number; readonly reviewing: number }[]
    } | null,
    BatchNotFound | AccessDenied
  >
  readonly counts: (
    tenantId: string,
    batchId: string,
    at: number | null,
    as: Principal,
  ) => Effect.Effect<RoundCounts, BatchNotFound | AccessDenied | MomentRefused>
  /** how many people come to something else by now */
  readonly moved: (
    tenantId: string,
    batchId: string,
    at: number,
    as: Principal,
  ) => Effect.Effect<
    number,
    BatchNotFound | AccessDenied | MomentRefused | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
}

export const choosingOf = ({ history, requireRound, roundNow }: Services): Choosing => ({
  span: Effect.fn('Publications.span')(function* (tenantId, batchId, as) {
    yield* requireRound(tenantId, batchId, as)
    const { begunAt: from, timezone, stages } = yield* history.round(tenantId, batchId)
    if (from === null) return null
    const to = Math.max(from + 1000, yield* Clock.currentTimeMillis)
    // each step is what had come of it by its end
    const moments = Array.from(
      { length: STEPS },
      (_, step) => Math.floor((from + ((to - from) * (step + 1)) / STEPS) / 1000) * 1000,
    )
    const reviewing = yield* history.reviewing(tenantId, batchId, moments)
    return {
      from,
      to,
      timezone,
      stages,
      steps: moments.map((at, step) => ({ at, reviewing: reviewing[step]! })),
    }
  }),

  counts: Effect.fn('Publications.momentCounts')(function* (tenantId, batchId, at, as) {
    yield* requireRound(tenantId, batchId, as)
    const { begunAt } = yield* history.round(tenantId, batchId)
    // now is the second that has passed: counting waits for nobody
    const now = Math.floor((yield* Clock.currentTimeMillis) / 1000) * 1000
    const { position } = yield* history.moment(
      tenantId,
      batchId,
      at ?? Math.max(now, begunAt ?? now),
    )
    return yield* history.counts(tenantId, batchId, position)
  }),

  moved: Effect.fn('Publications.momentMoved')(function* (tenantId, batchId, at, as) {
    yield* requireRound(tenantId, batchId, as)
    const { position } = yield* history.moment(tenantId, batchId, at)
    const now = yield* roundNow(tenantId, batchId)
    if (now === null) return 0
    const then = yield* history.read(tenantId, batchId, position)
    return comparisonOf(sideAt(then), now.side, []).people.length
  }),
})
