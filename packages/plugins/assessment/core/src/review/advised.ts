import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'
import { type Advice, Advisers } from '../advice/advice.ts'
import { BasisCatalog, type BasisText } from '../advice/basis.ts'
import { ReviewNotFound } from '../errors.ts'
import { dieQuery } from '../server/context.ts'
import { instanceOf } from './db.ts'
import type { ReviewDeps } from './deps.ts'
import type { ReviewStanding } from './standing.ts'

// What whoever judges a round has beside the claim: what its question is
// judged by, and what advisers have to say of it.
//
// Not for its subject, who reads the rest of their round through another
// door: these are notes among reviewers, and a claimant who read them would
// file to them.

export interface AdvisedMethods {
  /** everything the question is judged by besides its own rule, in the order it is to be read */
  readonly reviewBasis: (
    tenantId: string,
    instanceId: string,
    as: Principal,
  ) => Effect.Effect<readonly BasisText[], ReviewNotFound, BasisCatalog>
  readonly reviewAdvice: (
    tenantId: string,
    instanceId: string,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<readonly Advice[], ReviewNotFound, Advisers>
  /** a reviewer has the round open: what is still being looked at is looked at first */
  readonly wantAdvice: (
    tenantId: string,
    instanceId: string,
    as: Principal,
  ) => Effect.Effect<void, ReviewNotFound, Advisers>
}

export const makeAdvisedMethods = (
  deps: ReviewDeps,
  { mayRead }: ReviewStanding,
): AdvisedMethods => {
  const { withDb } = deps

  /** refuses everybody but whoever may judge the round now, or runs the batch it is of */
  const requireReader = Effect.fnUntraced(function* (
    tenantId: string,
    instanceId: string,
    as: Principal,
  ) {
    const row = yield* dieQuery(withDb(instanceOf(tenantId, instanceId)))
    if (row === null || row.subjectUserId === as.userId) return yield* new ReviewNotFound()
    if (yield* dieQuery(withDb(mayRead(tenantId, row, as)))) return row
    if (!(yield* deps.rosterReach(as, tenantId, row.batchId))) return yield* new ReviewNotFound()
    return row
  })

  return {
    reviewBasis: Effect.fn('Assessment.reviewBasis')(function* (tenantId, instanceId, as) {
      const { batchId, itemId } = yield* requireReader(tenantId, instanceId, as)
      const catalog = yield* BasisCatalog
      return yield* dieQuery(withDb(catalog.of(tenantId, batchId, itemId)))
    }),

    reviewAdvice: Effect.fn('Assessment.reviewAdvice')(
      function* (tenantId, instanceId, locale, as) {
        yield* requireReader(tenantId, instanceId, as)
        const said = yield* Effect.forEach(yield* Advisers, (adviser) =>
          adviser.of(tenantId, instanceId, locale),
        )
        return said.filter((one) => one !== null)
      },
    ),

    wantAdvice: Effect.fn('Assessment.wantAdvice')(function* (tenantId, instanceId, as) {
      yield* requireReader(tenantId, instanceId, as)
      yield* Effect.forEach(yield* Advisers, (adviser) => adviser.wanted(tenantId, instanceId), {
        discard: true,
      })
    }),
  }
}
