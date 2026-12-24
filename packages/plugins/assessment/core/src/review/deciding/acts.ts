import { Effect } from 'effect'
import { bumpParticipantAttention } from '../../entry/attention-db.ts'
import { setEntryState } from '../../entry/db.ts'
import { standingPlace } from '../../entry/participant-db.ts'
import { advanceReviewInstance, insertReviewEvent } from '../../entry/round-db.ts'
import { ReviewConflict } from '../../errors.ts'
import { currentRecognitionOf, insertRecognition } from '../../scoring/recognition-db.ts'
import type { RecognitionValues } from '../../scoring/recognition.ts'
import { isPanelStage, resolveArrival } from '../chain.ts'
import { refuse } from '../deps.ts'
import { createPanel } from '../panel-db.ts'
import type { Determined } from './determination.ts'
import type { DecisionSite } from './site.ts'
import type { Wording } from './wording.ts'

// What a word does: the record of it, the determination it settles on, and
// where the round and the claim stand after it.

/** a determination as the record of a word carries it */
const recorded = (one: Determined | null) =>
  one === null
    ? {}
    : {
        recognitionPayload: one.values,
        recognitionReason: one.reason,
        recognitionHash: one.hash,
      }

export const actsOf = (
  { tenantId, instanceId, as, action, row, policy, here }: DecisionSite,
  wording: Wording,
  determined: Determined | null,
) => {
  const say = (kind: string) =>
    insertReviewEvent({
      tenantId,
      reviewInstanceId: instanceId,
      kind,
      actorId: as.userId,
      // where it was said, so a round re-routed onto a newer policy
      // can still answer "which level approved this"
      route: here.route,
      stageId: here.id,
      reason: wording.reason,
      comment: wording.comment,
      ...(wording.suggestion !== undefined ? { suggestedPayload: wording.suggestion } : {}),
      ...recorded(determined),
    })
  /** the round's own word, spoken by no one: a sitting concluding */
  const sayFrom = (
    kind: string,
    actorId: string | null,
    /** the sitting's proposal, with its own explanation if it gave one */
    proposal: Determined | null = null,
  ) =>
    insertReviewEvent({
      tenantId,
      reviewInstanceId: instanceId,
      kind,
      actorId,
      route: here.route,
      stageId: here.id,
      ...recorded(proposal),
    })

  /**
   * The determination this round settles on, written down.
   *
   * Appended, never edited: if this claim already stood recognised
   * as something, the new determination supersedes that one by
   * pointing at it, so an appeal reads as "provincial, then
   * national" rather than as a value whose history is gone. The
   * pointer moves in the same statement that moves the status,
   * because an approved claim without a determination is a row the
   * table refuses.
   */
  const settle = (
    values: RecognitionValues,
    eventId: string,
    /**
     * who determined it: the judge whose word ended the round,
     * or nobody when a sitting did - its text was fixed by the
     * first approving ballot and adopted by every seat, so the
     * last voter is no more its author than the others
     */
    determiner: string | null = as.userId,
  ) =>
    Effect.gen(function* () {
      const standing = yield* currentRecognitionOf(tenantId, row.entryId)
      return yield* insertRecognition({
        tenantId,
        batchId: row.batchId,
        entryId: row.entryId,
        entryRevisionId: row.revisionId,
        itemId: row.itemId,
        itemRevisionId: row.recognitionRevisionId,
        values,
        source: 'review',
        // who determined it, the way the other two doors that
        // write a determination already record. Without it every
        // reviewed claim came back with an unknown determiner,
        // while a recorded one names the registrar.
        createdBy: determiner,
        reviewInstanceId: instanceId,
        reviewEventId: eventId,
        ...(standing === null ? {} : { supersedesId: standing.id }),
      })
    })

  /**
   * The one place a round moves the claim (§32.21), whichever
   * kind of step concluded it. A first round is standing at
   * `in_review`; a round reconsidering a settled decision left the
   * claim where it was, so the states it may move from are all
   * three. What it lands on is the same either way: a correction and
   * an upheld decision both leave an approval approved, a revocation
   * makes it a rejection.
   *
   * A claim in none of those states, or one whose pointer names
   * another round, is not standing on this round any more, and
   * the whole transaction is refused rather than leaving a
   * concluded round, and a determination, beside a claim that
   * never moved.
   */
  const concludeClaim = (to: 'approved' | 'rejected', recognitionId?: string) =>
    Effect.gen(function* () {
      const moved = yield* setEntryState({
        tenantId,
        entryId: row.entryId,
        from: ['in_review', 'approved', 'rejected'],
        atRound: instanceId,
        to,
        ...(recognitionId === undefined ? {} : { currentRecognitionId: recognitionId }),
      })
      if (!moved) return yield* new ReviewConflict()
      // the verdict is the owner's news, not the stage handovers
      // on the way to it (§32.72)
      yield* bumpParticipantAttention(tenantId, row.entryId)
    })

  /**
   * Climbs the ladder from `from`: the next rung somebody
   * independent can stand at, stepping over rungs held only by
   * this round's own earlier judges, blocking on a genuinely
   * unstaffed one. The acting event is already written, so the
   * walker's independence rule counts the very act being taken.
   */
  const climb = (from: number) =>
    Effect.gen(function* () {
      const landing = yield* resolveArrival({
        tenantId,
        batchId: row.batchId,
        policy,
        route: 'escalation',
        from,
        subjectUserId: row.subjectUserId,
        actorId: row.actorId,
        excludeJudgedOfInstanceId: instanceId,
        conflictSkip: true,
      })
      if (landing === null) return yield* refuse(action, 'chain-ends-here')
      // a vacant rung is a place too: the round stands there
      // blocked, and the word that sent it keeps its effect
      const place = yield* standingPlace(tenantId, landing.stage)
      if (place === null) return yield* refuse(action, 'chain-ends-here')
      const moved = yield* advanceReviewInstance({
        tenantId,
        instanceId,
        fromRoute: here.route,
        fromStageId: here.id,
        toRoute: 'escalation',
        toStageId: landing.stage.id,
        roleIds: landing.stage.roleIds,
        nodeId: place.nodeId,
        nodePath: place.nodePath,
        state: landing.state,
        blockedReason: landing.blockedReason,
      })
      if (!moved) return yield* new ReviewConflict()
      // the steps stepped over, on the record: the chain view and
      // the trail both read them off the round itself
      for (const stepped of landing.skipped) {
        yield* insertReviewEvent({
          tenantId,
          reviewInstanceId: instanceId,
          kind: 'stage-skipped',
          actorId: null,
          route: 'escalation',
          stageId: stepped.id,
        })
      }
      if (landing.state === 'blocked') {
        yield* insertReviewEvent({
          tenantId,
          reviewInstanceId: instanceId,
          kind: 'assignee-not-found',
          actorId: null,
          route: 'escalation',
          stageId: landing.stage.id,
        })
      } else if (isPanelStage(landing.stage)) {
        yield* createPanel({
          tenantId,
          reviewInstanceId: instanceId,
          route: 'escalation',
          stageId: landing.stage.id,
          members: landing.eligible,
        })
      }
    })

  return { say, sayFrom, settle, concludeClaim, climb }
}

export type DecisionActs = ReturnType<typeof actsOf>
