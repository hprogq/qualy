import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { ReviewNotFound } from '../errors.ts'
import { activeParticipantByUser } from '../roster/db.ts'
import { dieQuery } from '../server/context.ts'
import { instanceOf } from './db.ts'
import type { ReviewDeps } from './deps.ts'
import type { ReviewDetail } from './detail.ts'
import type { ReviewStanding } from './standing.ts'
import { reviewersVeiled } from './veil.ts'
import type { ReviewDetailView } from './views.ts'

// One round opened by whoever may read it.

export interface OpeningMethods {
  readonly getReviewInstance: (
    tenantId: string,
    instanceId: string,
    as: Principal,
  ) => Effect.Effect<ReviewDetailView, ReviewNotFound>
}

export const makeOpeningMethods = (
  deps: ReviewDeps,
  { assembleDetail }: ReviewDetail,
  { mayRead }: ReviewStanding,
): OpeningMethods => {
  const { withDb } = deps

  const getReviewInstance: OpeningMethods['getReviewInstance'] = Effect.fn(
    'Assessment.getReviewInstance',
  )(function* (tenantId, instanceId, as) {
    const row = yield* dieQuery(withDb(instanceOf(tenantId, instanceId)))
    if (row === null) return yield* new ReviewNotFound()
    // who may see a round: its subject, whoever is judging its OPEN stage,
    // and staff whose administrative reach covers the batch - anyone else,
    // the reviewers of every finished stage included, learns nothing, not
    // even that it exists
    const judge = yield* dieQuery(withDb(mayRead(tenantId, row, as)))
    if (row.subjectUserId !== as.userId && !judge) {
      const admin = yield* deps.rosterReach(as, tenantId, row.batchId)
      if (!admin) return yield* new ReviewNotFound()
    }
    const gate = yield* deps.reviewGate(tenantId, row.batchId)
    const canDecide =
      judge && row.state === 'active' && row.batchStatus === 'active' && gate.allowed
    // turning an ordinary review into an escalation is its own thing a phase opens
    // and closes: during an appeal window there is nothing to escalate
    // about, because an appeal is already on the escalation route
    const escalationDecision = yield* deps.escalateGate(tenantId, row.batchId)
    // the subject reads their own round through this door as well, and the
    // people judging it are kept from them here as on every other door
    const veilReviewers = yield* reviewersVeiled(deps.phaseOpens, {
      tenantId,
      batchId: row.batchId,
      subjectUserId: row.subjectUserId,
      readerUserId: as.userId,
    })
    return yield* dieQuery(
      withDb(
        assembleDetail(tenantId, row, {
          canDecide,
          workingRecognitions: judge,
          mayEscalate: escalationDecision.allowed,
          resolveReviewers: true,
          veilReviewers,
          veilAhead: !(yield* deps.phaseOpens(
            tenantId,
            row.batchId,
            'assessment.review.view-chain',
          )),
          canCancelSupplement:
            judge &&
            row.state === 'awaiting_supplement' &&
            row.batchStatus === 'active' &&
            gate.allowed,
          // deliberately no phase gate: the open ask is the whole capability,
          // for somebody still on the roster - the answer itself asks that too
          answerable:
            row.subjectUserId === as.userId &&
            row.state === 'awaiting_supplement' &&
            row.batchStatus === 'active' &&
            (yield* dieQuery(withDb(activeParticipantByUser(tenantId, row.batchId, as.userId)))) !==
              null,
        }),
      ),
    )
  })

  return { getReviewInstance }
}
