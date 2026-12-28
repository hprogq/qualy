import { Effect } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { lockBatch } from '../batch/db.ts'
import { setEntryState } from '../entry/db.ts'
import { participantOf, staffReachesParticipant, standingPlace } from '../entry/participant-db.ts'
import {
  hasOpenRound,
  insertReviewEvent,
  insertReviewInstance,
  nextRoundNo,
} from '../entry/round-db.ts'
import { BatchNotFound, BatchReadOnly, EntryActionRefused, ReviewNotFound } from '../errors.ts'
import { itemOf, revisionOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import { dieQuery } from '../server/context.ts'
import { isPanelStage, resolveArrival, resolvePolicy } from './chain.ts'
import { conclusionOfEntry, type ConclusionTarget, targetColumns } from './conclusion.ts'
import { appealContextOf, instanceOf, revisionAuthorOf } from './db.ts'
import { refuse, type ReviewDeps } from './deps.ts'
import type { ReviewDetail } from './detail.ts'
import { createPanel } from './panel-db.ts'
import { readPolicy } from './policy.ts'
import { reviewersVeiled } from './veil.ts'
import type { ReviewDetailView } from './views.ts'

// Opening a conclusion again: whoever it is about appeals it, or staff reopen
// it.

export interface ContestMethods {
  /**
   * Contest the decision a claim currently stands on.
   *
   * By the claim, not by the round: what is being disputed is "the school
   * says this is worth X", and that sentence is true whether a reviewer said
   * it or a member of staff wrote it down. An administrative record has no
   * round at all, and asking for one here is what left a student able to
   * delete a penalty but not to argue with it.
   */
  readonly appealEntry: (
    tenantId: string,
    entryId: string,
    input: { reason: string },
    as: Principal,
  ) => Effect.Effect<
    ReviewDetailView,
    ReviewNotFound | BatchReadOnly | EntryActionRefused | BatchNotFound
  >
  /**
   * Staff contesting a claim's conclusion on its participant's behalf: a
   * round that walks the whole escalation route, as an appeal does, without
   * spending the participant's appeal.
   */
  readonly reopenEntry: (
    tenantId: string,
    entryId: string,
    input: { reason: string },
    as: Principal,
  ) => Effect.Effect<
    ReviewDetailView,
    ReviewNotFound | BatchReadOnly | EntryActionRefused | BatchNotFound
  >
}

export const makeContestMethods = (
  deps: ReviewDeps,
  { assembleDetail }: ReviewDetail,
): ContestMethods => {
  const { withDb } = deps

  /**
   * Opens the round that contests a claim's conclusion: an appeal by its
   * participant, or a reopening by staff on the participant's behalf
   * (ruling of 2026-09-25). Both walk the whole escalation route from its
   * first live step, and both leave the claim standing where it stood until
   * the round concludes. The callers have already locked the batch and
   * judged the caller; this is the part that is the same for both.
   */
  const openContestingRound = (input: {
    tenantId: string
    row: {
      readonly entryId: string
      readonly batchId: string
      readonly itemId: string
      /** a conclusion stands on a decided claim, and the round leaves it so */
      readonly status: 'approved' | 'rejected'
      readonly participantId: string
      readonly revisionId: string
      readonly subjectUserId: string
    }
    target: ConclusionTarget
    origin: 'appeal' | 'reopen'
    actorUserId: string
    reason: string
  }) =>
    Effect.gen(function* () {
      const { tenantId, row } = input
      const action = input.origin
      const item = yield* itemOf(tenantId, row.itemId)
      if (item === null || item.currentRevisionId === null) {
        return yield* refuse(action, 'item-not-configured')
      }
      // a withdrawn question ends the rounds it was asking (§12), and
      // it does not start new ones; its decided claims stand as they are
      if (item.status !== 'active') return yield* refuse(action, 'item-not-active')
      const live = yield* revisionOf(tenantId, item.currentRevisionId)
      if (live === null) return yield* refuse(action, 'item-not-configured')
      const filing = yield* revisionAuthorOf(tenantId, row.revisionId)
      if (filing === null) return yield* refuse(action, 'nothing-to-appeal')
      const participant = yield* participantOf(tenantId, row.batchId, row.participantId)
      if (participant === null || participant.status !== 'active') {
        return yield* refuse(action, 'participant-not-active')
      }
      const policy = yield* resolvePolicy({
        tenantId,
        batchId: row.batchId,
        policy: readPolicy(live.reviewPolicy),
        lineage: participant.anchorLineage,
      })
      // A contesting round walks the escalation route and nothing else,
      // from its first live step; a question with none configured has
      // nowhere to hear one, which is a different answer from one whose
      // steps name no level above this person. The walk applies the
      // arrival rules (§32.66): a step held only by conflicted people -
      // the participant themselves, say - is stepped over, an unstaffed
      // one blocks. The prior round's judges are eligible again on
      // purpose: this is a fresh round, and their word is a fact of the
      // old one.
      if (policy.escalation.length === 0) return yield* refuse(action, 'no-appeal-route')
      const landing = yield* resolveArrival({
        tenantId,
        batchId: row.batchId,
        policy,
        route: 'escalation',
        from: 0,
        subjectUserId: participant.userId,
        actorId: filing.actorId,
        conflictSkip: true,
      })
      if (landing === null) return yield* refuse(action, 'review-level-missing')
      const place = yield* standingPlace(tenantId, landing.stage)
      if (place === null) return yield* refuse(action, 'review-level-missing')
      const roundNo = yield* nextRoundNo(tenantId, row.entryId)
      const opened = yield* insertReviewInstance({
        tenantId,
        entryId: row.entryId,
        // the same filing: an appeal disputes the conclusion, not the
        // material, and changing the material is the other door
        revisionId: row.revisionId,
        roundNo,
        origin: input.origin,
        initiator: input.origin === 'appeal' ? 'participant' : 'staff',
        ...targetColumns(input.target),
        policyRevisionId: live.id,
        recognitionRevisionId: live.id,
        effectivePolicy: policy,
        route: 'escalation',
        stageId: landing.stage.id,
        roleIds: landing.stage.roleIds,
        nodeId: place.nodeId,
        nodePath: place.nodePath,
        state: landing.state,
        blockedReason: landing.blockedReason,
      })
      yield* insertReviewEvent({
        tenantId,
        reviewInstanceId: opened,
        kind: input.origin === 'appeal' ? 'appealed' : 'reopened',
        actorId: input.actorUserId,
        route: 'escalation',
        stageId: landing.stage.id,
        comment: input.reason,
      })
      for (const stepped of landing.skipped) {
        yield* insertReviewEvent({
          tenantId,
          reviewInstanceId: opened,
          kind: 'stage-skipped',
          actorId: null,
          route: 'escalation',
          stageId: stepped.id,
        })
      }
      if (landing.state === 'blocked') {
        yield* insertReviewEvent({
          tenantId,
          reviewInstanceId: opened,
          kind: 'assignee-not-found',
          actorId: null,
          route: 'escalation',
          stageId: landing.stage.id,
        })
      } else if (isPanelStage(landing.stage)) {
        yield* createPanel({
          tenantId,
          reviewInstanceId: opened,
          route: 'escalation',
          stageId: landing.stage.id,
          members: landing.eligible,
        })
      }
      // The claim keeps the standing it already had (§32.21): a round
      // is a reconsideration of a settled decision, not a withdrawal of
      // it, and status moves only in the round's own terminal
      // transaction. Moving it here made contesting a deduction the way
      // to stop the deduction counting - the "score held in suspense"
      // reading that ruling voids in as many words. What a reader needs in order to
      // know a round is open is the round itself, which is attached in
      // the same statement.
      const moved = yield* setEntryState({
        tenantId,
        entryId: row.entryId,
        from: ['approved', 'rejected'],
        to: row.status,
        currentReviewInstanceId: opened,
      })
      if (!moved) return yield* refuse(action, 'nothing-to-appeal')
      yield* deps.arrived({
        tenantId,
        batchId: row.batchId,
        entryId: row.entryId,
        subjectUserId: row.subjectUserId,
        instanceId: opened,
        because: 'contested',
      })
      yield* announce(tenantId, row.batchId, [
        { kind: 'review-instance-changed' },
        { kind: 'review-inbox-changed' },
        { kind: 'entries-changed', subjectUserId: row.subjectUserId },
        { kind: 'result-changed', subjectUserId: row.subjectUserId },
      ])
      return opened
    })

  /**
   * Contesting a decision that has already been made.
   *
   * A round of its own, against the same filing: nothing was rewritten, and
   * what is being disputed is the conclusion. It opens on the escalation
   * route and behaves like any other walk of it: every middle step gives an
   * opinion, and the last live step concludes, in either direction - an
   * appeal can end better or worse than the decision it contests.
   *
   * The other way out of a rejection is to change the material and submit
   * again, which is a different act on a different route. The two are
   * offered as two, because a screen that guesses which one somebody meant
   * gets it wrong for whoever was sure.
   */
  const appealEntry: ContestMethods['appealEntry'] = Effect.fn('Assessment.appealEntry')(
    function* (tenantId, entryId, input, as) {
      const located = yield* dieQuery(withDb(appealContextOf(tenantId, entryId)))
      if (located === null) return yield* new ReviewNotFound()
      // only its subject appeals; to anybody else the round is not theirs to
      // have an opinion about, and a stranger learns nothing
      if (located.subjectUserId !== as.userId) {
        const admin = yield* deps.rosterReach(as, tenantId, located.batchId)
        if (!admin) return yield* new ReviewNotFound()
        return yield* refuse('appeal', 'not-your-entry')
      }
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, located.batchId, as)
            if (locked!.status === 'archived') return yield* new BatchReadOnly()
            const reason = input.reason.trim()
            if (reason === '') return yield* refuse('appeal', 'reason-required')
            // Read under the lock, and nothing read before it is trusted:
            // an appeal is a state transition on the claim, and the claim
            // can have been decided again between the click and this line.
            const row = yield* appealContextOf(tenantId, entryId)
            if (row === null) return yield* new ReviewNotFound()
            if (row.revisionId === null) return yield* refuse('appeal', 'nothing-to-appeal')
            // one open round per claim: whoever is already looking at it
            // finishes before anybody contests anything. Ahead of the
            // staleness test on purpose - a round in flight is the more
            // useful thing to be told about, and it is also why the
            // conclusion behind it is no longer the current one.
            if (yield* hasOpenRound(tenantId, entryId)) {
              return yield* refuse('appeal', 'review-already-open')
            }
            // The window, asked here and not at the door (§32.75): an appeal
            // is a transition on the claim, so what may be done to the claim
            // is read under the same lock that orders the transition. Asked
            // before it, an administrator narrowing the phase's profile or
            // taking the participant off the roster in that gap would be
            // answered with a permission that had already been withdrawn.
            const decision = yield* deps
              .authorize(as, 'assessment.entry.appeal', row.batchId, {
                participantId: row.participantId,
              })
              .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)))
            if (!decision.allowed) return yield* refuse('appeal', decision.reason)

            // What is being contested: the conclusion the claim stands on -
            // the round, or for a fact decided without one the determination
            // or the revocation itself. A claim approved by the rule alone
            // stands on none of these: nobody formed an opinion there, the
            // configuration did, and the way to change that is to change the
            // question.
            const contested = yield* conclusionOfEntry(tenantId, entryId)
            if (contested === null) return yield* refuse('appeal', 'nothing-to-appeal')
            // One appeal per conclusion (ruling of 2026-09-25): a conclusion
            // an appeal itself reached is not contested again, and neither
            // is one somebody already contested. The database holds the same
            // line; this says it in words first.
            if (contested.exhausted) return yield* refuse('appeal', 'appeal-exhausted')
            const opened = yield* openContestingRound({
              tenantId,
              row: {
                ...row,
                revisionId: row.revisionId,
                status: row.status === 'approved' ? 'approved' : 'rejected',
              },
              target: contested.target,
              origin: 'appeal',
              actorUserId: as.userId,
              reason,
            })
            const written = (yield* instanceOf(tenantId, opened))!
            return yield* assembleDetail(tenantId, written, {
              canDecide: false,
              resolveReviewers: false,
              // the caller is the subject: the answer is read by them
              veilReviewers: yield* reviewersVeiled(deps.phaseOpens, {
                tenantId,
                batchId: written.batchId,
                subjectUserId: written.subjectUserId,
                readerUserId: as.userId,
              }),
            })
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  /**
   * Staff contesting a claim's conclusion on its participant's behalf
   * (ruling of 2026-09-25): the whole escalation route, from its first live
   * step, exactly as an appeal walks it. It is not the participant's appeal
   * and does not spend it - the conclusion it reaches is new, and its
   * participant may contest that one. A question without an escalation
   * route cannot be reopened; re-determining is the other way to correct a
   * conclusion, and needs no route.
   */
  const reopenEntry: ContestMethods['reopenEntry'] = Effect.fn('Assessment.reopenEntry')(
    function* (tenantId, entryId, input, as) {
      const located = yield* dieQuery(withDb(appealContextOf(tenantId, entryId)))
      if (located === null) return yield* new ReviewNotFound()
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, located.batchId, as)
            if (locked!.status === 'archived') return yield* new BatchReadOnly()
            // Authority first, on the locked connection: somebody who holds
            // nothing here learns nothing about the claim, not even that it
            // exists.
            const decision = yield* deps
              .authorize(as, 'assessment.review.reopen', located.batchId, {
                participantId: located.participantId,
              })
              .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)))
            if (!decision.allowed && decision.layer === 'authority') {
              const admin = yield* deps.rosterReach(as, tenantId, located.batchId)
              if (!admin) return yield* new ReviewNotFound()
            }
            if (!decision.allowed) return yield* refuse('reopen', decision.reason)
            const reason = input.reason.trim()
            if (reason === '') return yield* refuse('reopen', 'reason-required')
            const row = yield* appealContextOf(tenantId, entryId)
            if (row === null) return yield* new ReviewNotFound()
            if (row.revisionId === null) return yield* refuse('reopen', 'nothing-to-appeal')
            // a claim of one's own is contested by appealing it, which is
            // counted; reopening it would be a second appeal by another door
            if (row.subjectUserId === as.userId) {
              return yield* refuse('reopen', 'self-reopen-refused')
            }
            const participant = yield* participantOf(tenantId, row.batchId, row.participantId)
            if (participant === null) return yield* new ReviewNotFound()
            const reaches = yield* staffReachesParticipant({
              tenantId,
              batchId: row.batchId,
              userId: as.userId,
              permissionCode: 'assessment.review.reopen',
              participant,
            })
            if (!reaches) return yield* refuse('reopen', 'participant-out-of-reach')
            if (yield* hasOpenRound(tenantId, entryId)) {
              return yield* refuse('reopen', 'review-already-open')
            }
            const contested = yield* conclusionOfEntry(tenantId, entryId)
            if (contested === null) return yield* refuse('reopen', 'nothing-to-appeal')
            const opened = yield* openContestingRound({
              tenantId,
              row: {
                ...row,
                revisionId: row.revisionId,
                status: row.status === 'approved' ? 'approved' : 'rejected',
              },
              target: contested.target,
              origin: 'reopen',
              actorUserId: as.userId,
              reason,
            })
            const written = (yield* instanceOf(tenantId, opened))!
            return yield* assembleDetail(tenantId, written, {
              canDecide: false,
              resolveReviewers: false,
            })
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  return {
    appealEntry,

    reopenEntry,
  }
}
