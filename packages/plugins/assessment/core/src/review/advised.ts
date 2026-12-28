import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'
import { type Advice, Advisers } from '../advice/advice.ts'
import { ReviewNotFound } from '../errors.ts'
import type { QuestionPlace } from '../plugin.ts'
import { dieQuery } from '../server/context.ts'
import { instanceOf } from './db.ts'
import type { ReviewDeps } from './deps.ts'
import type { ReviewStanding } from './standing.ts'

// What whoever judges a round has beside the claim: what advisers have to say
// of it, and whatever other plugins keep for them.
//
// Not for its subject, who reads the rest of their round through another
// door: these are notes among reviewers, and a claimant who read them would
// file to them.

export interface AdvisedMethods {
  /** which question a round is about, for whoever may judge it or runs its batch and for nobody else */
  readonly reviewedQuestion: (
    tenantId: string,
    instanceId: string,
    as: Principal,
  ) => Effect.Effect<QuestionPlace, ReviewNotFound>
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
    reviewedQuestion: Effect.fn('Assessment.reviewedQuestion')(
      function* (tenantId, instanceId, as) {
        const { batchId, itemId } = yield* requireReader(tenantId, instanceId, as)
        return { batchId, itemId, manages: yield* deps.rosterReach(as, tenantId, batchId) }
      },
    ),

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
