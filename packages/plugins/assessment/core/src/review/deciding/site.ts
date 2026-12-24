import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { lockBatch } from '../../batch/db.ts'
import { BatchReadOnly, ReviewConflict, ReviewNotFound } from '../../errors.ts'
import { type ResolvedPolicy, type ResolvedStage, stageById } from '../chain.ts'
import { instanceOf, lockReviewInstance, type ReviewInstanceDetailRow } from '../db.ts'
import { refuse, type ReviewDeps } from '../deps.ts'
import type { ReviewStanding } from '../standing.ts'
import type { ReviewDecision, ReviewDecisionInput } from '../views.ts'
import { decisionsAt } from '../words.ts'

// Where a word is said: the round, held, and found ready to take it.

export interface DecisionSite {
  readonly tenantId: string
  readonly instanceId: string
  readonly as: Principal
  readonly action: ReviewDecision
  readonly row: ReviewInstanceDetailRow
  readonly policy: ResolvedPolicy
  /** the step the round stands at */
  readonly here: ResolvedStage
}

export const makeDecisionSite =
  (deps: ReviewDeps, { mayAct }: ReviewStanding) =>
  (tenantId: string, instanceId: string, input: ReviewDecisionInput, as: Principal) =>
    Effect.gen(function* () {
      const action = input.decision
      // where the round lives, and nothing else: a round never changes
      // batch, so this is safe to lock by and safe to be stale about
      const located = yield* instanceOf(tenantId, instanceId)
      if (located === null) return yield* new ReviewNotFound()
      const locked = yield* lockBatch(tenantId, located.batchId, as)
      if (locked!.status === 'archived') return yield* new BatchReadOnly()
      // The round row, taken under the batch lock and never before it:
      // panel votes and seat claims serialize here, and every panel
      // read below is post-lock. Order matters - a void or re-route
      // holds the batch and then touches instance rows, so locking
      // the instance first was a deadlock with everything (found the
      // hard way, as an ABBA kill under CI load).
      yield* lockReviewInstance(tenantId, instanceId)
      // Read again under the lock. Authority must still hold here,
      // and this must be the step the reviewer made the word for:
      // authority at the next step does not make an older word a
      // decision knowingly made at that next step.
      const row = yield* instanceOf(tenantId, instanceId)
      if (row === null) return yield* new ReviewNotFound()
      const judge = yield* mayAct(tenantId, row, as)
      if (!judge) {
        // the read rule decides what the refusal admits: a reader is
        // told they may not act, a stranger that there is nothing here
        const admin = yield* deps.rosterReach(as, tenantId, row.batchId)
        if (row.subjectUserId === as.userId || admin) {
          return yield* refuse(action, 'not-reviewer')
        }
        return yield* new ReviewNotFound()
      }
      if (
        row.currentRoute !== input.expectedStage.route ||
        row.currentStageId !== input.expectedStage.stageId
      ) {
        return yield* refuse(action, 'review-stage-changed')
      }
      const gate = yield* deps.reviewGate(tenantId, row.batchId)
      if (!gate.allowed) return yield* refuse(action, gate.reason)
      // a round that asked for more has nothing to decide until the
      // answer comes back or the ask is taken back
      if (row.state === 'awaiting_supplement') {
        return yield* refuse(action, 'awaiting-supplement')
      }
      // and a round that has already concluded takes no more words. The
      // single judge's terminal write says this for itself by failing
      // its compare-and-set; a panel would otherwise seat itself afresh
      // on a closed round and leave the sitting open behind it.
      if (row.state === 'completed') return yield* new ReviewConflict()

      const policy = row.effectivePolicy
      const here = stageById(policy, row.currentRoute, row.currentStageId)
      if (here === null) return yield* refuse(action, 'chain-unreadable')
      // Where this round stands decides what may be said here (§14,
      // §32.66): the ordinary route confirms step by step and may hand
      // the round to the escalation route while the phase opens that;
      // every middle step of that route gives an opinion, and only its
      // last live step concludes.
      const escalationDecision =
        action === 'escalate' && here.route === 'normal'
          ? yield* deps.escalateGate(tenantId, row.batchId)
          : { allowed: true as const }
      const allowed = decisionsAt(policy, here, {
        mayEscalate: escalationDecision.allowed,
      })
      if (!allowed.includes(action)) {
        // an escalation refused by the phase says so in the phase's own
        // words; anything else is simply not on offer here
        return yield* refuse(
          action,
          action === 'escalate' && !escalationDecision.allowed
            ? (escalationDecision as { reason: string }).reason
            : 'decision-not-available',
        )
      }
      return { tenantId, instanceId, as, action, row, policy, here } satisfies DecisionSite
    })
