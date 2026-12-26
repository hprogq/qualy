import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchNotFound, KeptRoundNotFound } from '../errors.ts'
import type { Asked, StatisticsAsking } from './asking.ts'
import { type KeptRound, KeptRoundCatalog } from './kept.ts'
import { type PlacedUnit, unitsOf } from './places.ts'

// What stands around the statistics of a round before any of them is told:
// what they can be read of, and whose they can be.

export interface StatisticsFrame {
  /** the copies kept of the round, the latest first */
  readonly copies: readonly KeptRound[]
  /** the reader is told of everybody, and not only of those a standing of theirs covers */
  readonly whole: boolean
  /** how many people a reader may be told of, and where those stand */
  readonly people: number
  readonly units: readonly PlacedUnit[]
  readonly types: readonly { readonly id: string; readonly name: string }[]
}

export interface StatisticsFrameMethods {
  readonly getStatistics: (
    tenantId: string,
    batchId: string,
    asked: Pick<Asked, 'source'>,
    as: Principal,
  ) => Effect.Effect<
    StatisticsFrame,
    BatchNotFound | AccessDenied | KeptRoundNotFound,
    KeptRoundCatalog
  >
}

export const makeStatisticsFrame = ({
  readerOf,
  sources,
}: StatisticsAsking): StatisticsFrameMethods => ({
  getStatistics: Effect.fn('Assessment.getStatistics')(function* (tenantId, batchId, asked, as) {
    const { scope } = yield* readerOf(tenantId, batchId, as)
    const located = yield* sources.located(scope, asked.source)
    return {
      copies: yield* (yield* KeptRoundCatalog).list(tenantId, batchId),
      whole: scope.reach === undefined,
      people: located.at.size,
      units: unitsOf(located),
      types: located.types,
    }
  }),
})
