import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { ReviewNotFound } from '../errors.ts'
import type { ReviewInstanceDetailRow } from './db.ts'
import { refuse, type ReviewDeps } from './deps.ts'
import { isOpenReviewState, userMayReview } from './reviewers-db.ts'
import { openAskRequesterOf } from './supplement-db.ts'

// Whether somebody may judge a round now, and whether they may read it.

export const makeReviewStanding = (deps: ReviewDeps) => {
  /**
   * Whether this person matches the round's CURRENT stage. For acting that
   * is the whole question - the state machine behind each act answers
   * "closed" and "waiting" precisely, and the reviewer who just lost a race
   * to a peer deserves "somebody already handled this", not "nothing here".
   * For READING it is only half: see mayRead, which also requires the round
   * to still be open, because a reviewer's reach is their unfinished duty
   * and ends with their decision.
   */
  const mayAct = (tenantId: string, row: ReviewInstanceDetailRow, as: Principal) =>
    userMayReview({
      tenantId,
      userId: as.userId,
      instance: {
        id: row.id,
        batchId: row.batchId,
        currentRoute: row.currentRoute,
        currentNodeId: row.currentNodeId,
        currentRoleIds: row.currentRoleIds,
        subjectUserId: row.subjectUserId,
        actorId: row.actorId,
      },
    })

  /**
   * Whether this person may READ the round as its reviewer: the same
   * boundary the entry side's mayReviewEntry expresses in SQL - an open
   * round, and the reader at its current stage. A completed round keeps its
   * last stage on the row, and matching that stage used to keep reading
   * alive after the decision had handed the round on; the state gate is
   * what makes "submitted and moved on" mean "gone".
   *
   * An open ask narrows this further (§32.70): the stage is a shared pool,
   * but the ask is one reviewer's unfinished business. While the round
   * waits, only the reviewer who asked still holds it; a colleague's duty
   * ended the moment the ask went out, and resumes - for everyone eligible
   * - when the answer brings the round back to the pool.
   */
  const mayRead = (tenantId: string, row: ReviewInstanceDetailRow, as: Principal) =>
    row.state === 'awaiting_supplement'
      ? Effect.gen(function* () {
          const requester = yield* openAskRequesterOf(tenantId, row.id)
          if (requester !== as.userId) return false
          return yield* mayAct(tenantId, row, as)
        })
      : isOpenReviewState(row.state)
        ? mayAct(tenantId, row, as)
        : Effect.succeed(false)

  /**
   * The judge/admin/stranger triage every supplement door shares with
   * decideReview: a judge acts, a reader is told they may not, a stranger
   * learns nothing.
   */
  const requireJudge = (
    tenantId: string,
    row: ReviewInstanceDetailRow,
    as: Principal,
    action: string,
  ) =>
    Effect.gen(function* () {
      const judge = yield* mayAct(tenantId, row, as)
      if (judge) return
      const admin = yield* deps.rosterReach(as, tenantId, row.batchId)
      if (row.subjectUserId === as.userId || admin) {
        return yield* refuse(action, 'not-reviewer')
      }
      return yield* new ReviewNotFound()
    })

  return {
    mayAct,
    mayRead,
    requireJudge,
  }
}

export type ReviewStanding = ReturnType<typeof makeReviewStanding>
