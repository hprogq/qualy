import { Effect } from 'effect'
import { EntryPayloadInvalid, ReviewConflict } from '../../errors.ts'
import {
  canonicalRecognition,
  judgeRecognition,
  recognitionHash,
} from '../../scoring/recognition.ts'
import { isRouteEnd, type ResolvedStage, stageArrival } from '../chain.ts'
import { completeInstance, type ReviewInstanceDetailRow } from '../db.ts'
import {
  claimPanelSeat,
  createPanel,
  endPanelAssignment,
  insertVote,
  livePanelSeats,
  lockPanelRecognition,
  openPanelOf,
  panelRecognitionOf,
  resolvePanel,
  votesOfPanel,
} from '../panel-db.ts'
import type { DecisionActs } from './acts.ts'
import { determinationIssues, type Determining, type proving } from './determination.ts'
import type { DecisionSite } from './site.ts'
import type { Wording } from './wording.ts'

// A word said in a sitting, where every seat has one ballot and the round
// moves when all of them are cast.

/**
 * The stage's eligible judges under the same-round rule, as a list of ids:
 * the panel paths ask it to reconcile seats against the present.
 */
const reviewersAtStage = (
  tenantId: string,
  row: ReviewInstanceDetailRow,
  stage: ResolvedStage,
  instanceId: string,
) =>
  Effect.gen(function* () {
    const arrived = yield* stageArrival({
      tenantId,
      batchId: row.batchId,
      stage,
      subjectUserId: row.subjectUserId,
      actorId: row.actorId,
      excludeJudgedOfInstanceId: instanceId,
    })
    return arrived.eligible
  })

export const decideInSitting = (
  { tenantId, instanceId, as, action, row, policy, here }: DecisionSite,
  wording: Wording,
  { plan, seed, determined }: Determining,
  prove: ReturnType<typeof proving>,
  { say, sayFrom, settle, concludeClaim, climb }: DecisionActs,
) =>
  Effect.gen(function* () {
    // The sitting. Usually constituted when the round arrived; a
    // round that arrived blocked and healed constitutes it on
    // first contact, from whoever is eligible now.
    let panel = yield* openPanelOf(tenantId, instanceId)
    if (panel === null) {
      const arrived = yield* stageArrival({
        tenantId,
        batchId: row.batchId,
        stage: here,
        subjectUserId: row.subjectUserId,
        actorId: row.actorId,
        excludeJudgedOfInstanceId: instanceId,
      })
      if (arrived.state !== 'active') return yield* new ReviewConflict()
      yield* createPanel({
        tenantId,
        reviewInstanceId: instanceId,
        route: here.route,
        stageId: here.id,
        members: arrived.eligible,
      })
      panel = yield* openPanelOf(tenantId, instanceId)
      if (panel === null) return yield* new ReviewConflict()
    }
    // live truth about the seats: an unvoted occupant who lost
    // standing frees the seat here and now, not at the next patrol
    const seats = yield* livePanelSeats(tenantId, panel.id)
    const eligibleNow = new Set(
      here.nodeId === null ? [] : yield* reviewersAtStage(tenantId, row, here, instanceId),
    )
    for (const seat of seats) {
      if (seat.voted === null && !eligibleNow.has(seat.userId)) {
        yield* endPanelAssignment({
          tenantId,
          assignmentId: seat.assignmentId,
          reason: 'eligibility-lost',
        })
      }
    }

    if (action === 'escalate') {
      // one member pulling the matter up ends the sitting: raising
      // the level is safe, and the unturned ballots are moot
      const closed = yield* resolvePanel({
        tenantId,
        panelId: panel.id,
        resolution: 'escalated',
      })
      if (!closed) return yield* new ReviewConflict()
      yield* say('escalated')
      yield* climb(here.index + 1)
      return
    }

    // approve and reject are ballots; the sitting concludes when
    // every seat has spoken, and not a moment sooner - the point
    // of a panel is every judgment, not the first
    const own = seats.find(
      (seat) => seat.userId === as.userId && seat.voted === null && eligibleNow.has(seat.userId),
    )
    const taken =
      own !== undefined
        ? { assignmentId: own.assignmentId }
        : yield* claimPanelSeat({ tenantId, panelId: panel.id, userId: as.userId })
    if (taken === null) return yield* new ReviewConflict()

    // Establishing what a sitting is voting on, and voting on it,
    // are two acts.
    //
    // The first APPROVING ballot fixes the text: three reviewers
    // approving three different determinations is not a decision
    // anybody could act on, so every approval after it must be for
    // the same words or be refused. A refusal fixes nothing and is
    // held to nothing - "I cannot pass this" is answerable without
    // anybody having determined anything, and a sitting whose
    // first reviewer refuses would otherwise have to invent a
    // complete determination before it could say no. It costs
    // nothing in safety: the round can only end approved if every
    // ballot approved, and every approving ballot carried the one
    // frozen text.
    const frozen = yield* panelRecognitionOf(tenantId, panel.id)
    let ballotHash = frozen === null ? null : frozen.hash
    // A sitting in the middle of the escalation route concludes
    // nothing: its agreement is an opinion the next step starts
    // from. Only one standing at the route's last live step can
    // make its text a fact, and only that one is proven.
    const atEnd = isRouteEnd(policy, here)
    if (action === 'approve') {
      // Two ballots carry a determination toward becoming a fact:
      // the first, which fixes the text every later approval must
      // match, and the one that completes a sitting of approvals.
      // Each is proven against the question as it stands when it
      // is cast - the rule may have changed between them - and
      // the ballots in between prove nothing, because they decide
      // nothing on their own.
      const cast = yield* votesOfPanel(tenantId, panel.id)
      if (frozen === null) {
        const opening = canonicalRecognition(plan.recognitionSchemas, determined?.values ?? seed)
        const wrong = judgeRecognition(plan.recognitionSchemas, opening)
        if (wrong.length > 0) {
          return yield* new EntryPayloadInvalid({
            issues: determinationIssues(wrong),
          })
        }
        if (atEnd) {
          yield* prove('first-ballot', opening, { cast: cast.length })
        }
        yield* lockPanelRecognition({
          tenantId,
          panelId: panel.id,
          values: opening,
          hash: recognitionHash(opening),
          // frozen with its explanation: the round ends on this
          // text, so "why it differs from what we inherited" has
          // to travel with it or it is lost when the sitting
          // resolves
          reason: determined?.reason ?? null,
        })
        ballotHash = recognitionHash(opening)
      } else if (determined !== null && determined.hash !== frozen.hash) {
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'recognition', reason: 'panel-recognition-locked' }],
        })
      } else if (
        atEnd &&
        cast.length + 1 >= panel.seatCount &&
        cast.every((vote) => vote.decision === 'approve')
      ) {
        yield* prove('resolution', frozen.values, { cast: cast.length })
      }
    }
    yield* insertVote({
      tenantId,
      panelId: panel.id,
      assignmentId: taken.assignmentId,
      voterUserId: as.userId,
      decision: action,
      reason: wording.reason,
      comment: wording.comment,
      // what this ballot was cast on: the frozen text where one
      // exists, and nothing where a refusal came before any
      recognitionHash: ballotHash,
    })
    const votes = yield* votesOfPanel(tenantId, panel.id)
    if (votes.length >= panel.seatCount) {
      const unanimous = votes.every((vote) => vote.decision === 'approve')
      // What the sitting amounted to, settled before it is written
      // down: a split at the route's end is the refusal, and
      // resolving as 'escalated' first left the row saying it had
      // handed the matter up while the round closed rejected.
      const ends = !unanimous && atEnd
      const closed = yield* resolvePanel({
        tenantId,
        panelId: panel.id,
        resolution: unanimous ? 'approved' : ends ? 'rejected' : 'escalated',
      })
      if (!closed) return yield* new ReviewConflict()
      if (unanimous && !atEnd) {
        // Agreement in the middle of the route is the sitting's
        // opinion: its frozen text travels up as the next step's
        // starting point, and the round goes on.
        const sitting = yield* panelRecognitionOf(tenantId, panel.id)
        if (sitting === null) return yield* new ReviewConflict()
        yield* sayFrom('opinion-approved', null, sitting)
        yield* climb(here.index + 1)
      } else if (unanimous) {
        const won = yield* completeInstance({
          tenantId,
          instanceId,
          outcome: 'approved',
        })
        if (!won) return yield* new ReviewConflict()
        // The sitting's own word, and the determination it voted
        // on: the frozen proposal, not this last ballot's opinion.
        // Unanimous approval means every ballot was an approval,
        // and the first of those fixed the text - so there is one.
        const sitting = yield* panelRecognitionOf(tenantId, panel.id)
        if (sitting === null) return yield* new ReviewConflict()
        const eventId = yield* sayFrom('approved', null, sitting)
        const recognitionId = yield* settle(sitting.values, eventId, null)
        yield* concludeClaim('approved', recognitionId)
      } else if (ends) {
        // The end of the route owns the final no, and a sitting
        // held there has nowhere to hand a split to: the split is
        // the refusal. A panel is forbidden on the route's last
        // step, but that is checked by POSITION while the round
        // walks by RESOLUTION - a later step whose selector finds
        // nobody for this participant is stepped over, which can
        // leave this sitting as the last one. Climbing from here
        // refuses the whole transaction, which threw the deciding
        // vote away and left the round unable to ever conclude.
        const won = yield* completeInstance({
          tenantId,
          instanceId,
          outcome: 'rejected',
        })
        if (!won) return yield* new ReviewConflict()
        yield* sayFrom('rejected', null)
        yield* concludeClaim('rejected')
      } else {
        // anything short of every voice saying yes climbs, the
        // 0-for-all case included: the route's end owns the final
        // no, and it climbs with all the opinions attached
        yield* sayFrom('escalated', null)
        yield* climb(here.index + 1)
      }
    }
  })
