import { Effect } from 'effect'
import { insertEntryEvent, setEntryState } from '../entry/db.ts'
import { nodePathOf, participantOf } from '../entry/participant-db.ts'
import {
  cancelReviewInstance,
  insertReviewEvent,
  insertReviewInstance,
  nextRoundNo,
  repointReviewRound,
} from '../entry/round-db.ts'
import {
  enterableFrom,
  isPanelStage,
  type ResolvedPolicy,
  resolvePolicy,
  routeOf,
  stageArrival,
  stageStaffing,
} from '../review/chain.ts'
import { createPanel } from '../review/panel-db.ts'
import { readPolicy } from '../review/policy.ts'
import type { ItemRow } from './db.ts'
import type { MaterialFollower } from '../advice/arrivals.ts'
import type { OpenRoundRow } from './standing-db.ts'
import type { ChangeEffects, Incompatible } from './impact.ts'

// Carrying a changed question to the claims and the reviews that stand on it.

/**
 * The answer, carried out.
 *
 * Order is fixed and not negotiable: sending a claim back happens first,
 * and a claim sent back is never also re-routed. It is going to be filed
 * again, and the round that opens then walks the policy in force at that
 * moment - re-routing the round it is leaving would be work nobody ever
 * sees.
 */
export const propagate = (input: {
  tenantId: string
  item: ItemRow
  newRevisionId: string
  effects: ChangeEffects
  live: readonly { entryId: string; status: 'in_review' | 'approved' }[]
  rounds: readonly OpenRoundRow[]
  incompatible: readonly Incompatible[]
  /** until when the owners may put right what is sent back; null for no deadline */
  reviseBy: number | null
  nextPolicy: unknown
  actorId: string
  reason: string | null
  /** told of every round that goes on as another one */
  arrived: MaterialFollower
}) =>
  Effect.gen(function* () {
    const form = input.effects.form
    const sendBack = new Set(
      input.incompatible
        .filter((row) =>
          row.status === 'in_review' ? form?.inReview === 'return' : form?.approved === 'return',
        )
        .map((row) => row.entryId),
    )

    let returnedInReview = 0
    let returnedApproved = 0
    for (const row of input.live) {
      if (!sendBack.has(row.entryId)) continue
      const open = input.rounds.find((round) => round.entryId === row.entryId)
      if (open !== undefined) {
        const ended = yield* cancelReviewInstance({
          tenantId: input.tenantId,
          instanceId: open.id,
          outcome: 'superseded',
        })
        if (ended) {
          yield* insertReviewEvent({
            tenantId: input.tenantId,
            reviewInstanceId: open.id,
            kind: 'returned-for-revision',
            actorId: input.actorId,
            route: open.route,
            stageId: open.stageId,
            comment: input.reason,
          })
        }
      }
      const moved = yield* setEntryState({
        tenantId: input.tenantId,
        entryId: row.entryId,
        from: ['in_review', 'approved'],
        to: 'needs_revision',
        currentReviewInstanceId: null,
        reviseBy: input.reviseBy,
      })
      if (!moved) continue
      yield* insertEntryEvent({
        tenantId: input.tenantId,
        entryId: row.entryId,
        kind: 'revision-required',
        actorId: input.actorId,
        reason: input.reason,
        causeRevisionId: input.newRevisionId,
      })
      if (row.status === 'in_review') returnedInReview += 1
      else returnedApproved += 1
    }

    const choice = input.effects.review?.open ?? 'keep'
    const moving =
      choice === 'keep'
        ? []
        : input.rounds
            .filter((round) => !sendBack.has(round.entryId))
            .filter((round) => choice === 'reroute-all' || round.state === 'blocked')

    let rerouted = 0
    let keptOnOldPolicy = 0
    // What the rounds of one question keep re-asking, answered once and
    // held for the length of the move: the policy is read once rather than
    // per round, the chain is resolved once per distinct lineage (a class
    // of forty shares one), a landing unit's live path is read once, and a
    // step's membership is asked once. Nothing written below changes any
    // of those answers - no appointment, no move of the tree - and the
    // whole move is one transaction holding the batch row, so every
    // statement saved is time the batch is not stopped.
    const policy = readPolicy(input.nextPolicy)
    const chains = new Map<string, ResolvedPolicy>()
    const paths = new Map<string, string | null>()
    const staffing = stageStaffing()
    for (const round of moving) {
      const participant = yield* participantOf(
        input.tenantId,
        input.item.batchId,
        round.participantId,
      )
      if (participant === null) {
        keptOnOldPolicy += 1
        continue
      }
      const lineageKey = participant.anchorLineage
        .map((step) => `${step.nodeId}:${step.nodeTypeId}`)
        .join('>')
      let resolved = chains.get(lineageKey)
      if (resolved === undefined) {
        resolved = yield* resolvePolicy({
          tenantId: input.tenantId,
          batchId: input.item.batchId,
          policy,
          lineage: participant.anchorLineage,
        })
        chains.set(lineageKey, resolved)
      }
      // the step it is standing at, by name. If the new policy still has
      // it, the round carries on from there - which is the whole point of
      // "this level has nobody, so I am editing this level". The
      // administrator may instead send every migrated round back to the
      // start of its own route: a full re-review under the new policy,
      // route by route - a round already in escalation restarts
      // escalation, never the ordinary chain.
      const here = routeOf(resolved, round.route).find((stage) => stage.id === round.stageId)
      const landing =
        input.effects.review?.landing === 'route-start'
          ? enterableFrom(resolved, round.route, 0)
          : here !== undefined && here.nodeId !== null
            ? here
            : here !== undefined
              ? enterableFrom(resolved, round.route, here.index)
              : input.effects.review?.missingCurrentStage === 'refuse'
                ? null
                : input.effects.review?.missingCurrentStage === 'restart-route'
                  ? enterableFrom(resolved, round.route, 0)
                  : null
      if (landing === null) {
        // no guessing: a round whose step is gone stays where it is unless
        // the administrator said to start its route over
        keptOnOldPolicy += 1
        continue
      }
      // A vacant step is a place the new round can stand, blocked, the
      // same as every other entry to a step nobody holds (ADR 0007); only
      // a unit whose path is gone keeps the round on its old policy.
      let nodePath: string | null = null
      if (landing.nodeId !== null) {
        const known = paths.get(landing.nodeId)
        nodePath = known === undefined ? yield* nodePathOf(input.tenantId, landing.nodeId) : known
        paths.set(landing.nodeId, nodePath)
        if (nodePath === null) {
          keptOnOldPolicy += 1
          continue
        }
      }
      // An open round its claim no longer stands on was left behind by
      // an older path that moved the claim without ending the round.
      // Moving it would build a replacement nothing points at, so it stays
      // where it is, counted as kept, and is said in the log for whoever
      // tidies such rounds up; the save goes through.
      if (!round.claimStandsOnIt) {
        yield* Effect.logWarning(
          'review round left on its old policy: its claim stands elsewhere',
          {
            reviewInstanceId: round.id,
            entryId: round.entryId,
          },
        )
        keptOnOldPolicy += 1
        continue
      }
      const ended = yield* cancelReviewInstance({
        tenantId: input.tenantId,
        instanceId: round.id,
        outcome: 'superseded',
      })
      if (!ended) {
        keptOnOldPolicy += 1
        continue
      }
      yield* insertReviewEvent({
        tenantId: input.tenantId,
        reviewInstanceId: round.id,
        kind: 'rerouted',
        actorId: input.actorId,
        route: round.route,
        stageId: round.stageId,
        comment: input.reason,
      })
      // a re-route is a fresh round: the old round's judges carry no
      // exclusion into it, the same as an appeal's do not. The filing's
      // own author still does - a claim written by a proxy must not be
      // judged by that proxy, and passing the subject twice collapsed the
      // conflict set to one person and seated them.
      const arrived = yield* stageArrival({
        tenantId: input.tenantId,
        batchId: input.item.batchId,
        stage: landing,
        subjectUserId: participant.userId,
        actorId: round.actorId,
        staffing,
      })
      const roundNo = yield* nextRoundNo(input.tenantId, round.entryId)
      // a new round, never an edit to the old one: "why did it go there"
      // has to survive the change that moved it
      const opened = yield* insertReviewInstance({
        tenantId: input.tenantId,
        entryId: round.entryId,
        revisionId: round.revisionId,
        roundNo,
        // A round keeps what it is across a re-route. An appeal moved onto
        // a newer chain is still an appeal: withdrawal reads origin off
        // the round a claim currently stands on, and a replacement that
        // called itself an ordinary re-route made a contested verdict
        // withdrawable, which would wash it back to a draft - and the
        // conclusion it reaches would have looked appealable again. A
        // staff reopening stays one for the same reasons.
        origin: round.origin === 'appeal' || round.origin === 'reopen' ? round.origin : 'reroute',
        // and what it was contesting travels with it - whichever pointer
        // it held. An appeal against an administrative determination that
        // lost this on a re-route would quietly re-seed from the filing,
        // which is the exact thing the pointer exists to prevent.
        ...(round.appealedInstanceId !== null
          ? { appealedInstanceId: round.appealedInstanceId }
          : {}),
        ...(round.appealedRecognitionId !== null
          ? { appealedRecognitionId: round.appealedRecognitionId }
          : {}),
        ...(round.appealedEventId !== null ? { appealedEventId: round.appealedEventId } : {}),
        initiator: 'staff',
        supersedesInstanceId: round.id,
        policyRevisionId: input.newRevisionId,
        recognitionRevisionId: input.newRevisionId,
        effectivePolicy: resolved,
        route: landing.route,
        stageId: landing.id,
        roleIds: landing.roleIds,
        nodeId: landing.nodeId,
        nodePath,
        state: arrived.state,
        blockedReason: arrived.blockedReason,
      })
      // The old round's `rerouted` event is the administrator's one act;
      // the new round says how it began through origin + supersedes, and a
      // second identical event here read as the same thing done twice.
      if (arrived.state === 'blocked') {
        yield* insertReviewEvent({
          tenantId: input.tenantId,
          reviewInstanceId: opened,
          kind: 'assignee-not-found',
          actorId: null,
          route: landing.route,
          stageId: landing.id,
        })
      } else if (isPanelStage(landing)) {
        // the landing is a sitting: constitute it from whoever is
        // eligible on arrival, the same as any other entry to the stage
        yield* createPanel({
          tenantId: input.tenantId,
          reviewInstanceId: opened,
          route: landing.route,
          stageId: landing.id,
          members: arrived.eligible,
        })
      }
      // The claim follows its round onto the replacement, whatever it
      // reads: a first round's claim is `in_review`, an appeal's keeps the
      // approval or refusal it had (§32.21). Asked by status, an appeal's
      // claim went on pointing at the round just superseded - the card
      // said nothing was open, and the claim could never be appealed
      // again. A claim that was not standing on the round moved here is
      // data this save must not build on, so the whole save fails.
      const followed = yield* repointReviewRound({
        tenantId: input.tenantId,
        entryId: round.entryId,
        from: round.id,
        to: opened,
      })
      if (!followed) {
        return yield* Effect.die(
          new Error(
            `review round ${round.id} was re-routed, but its entry ${round.entryId} was not standing on it`,
          ),
        )
      }
      yield* input.arrived({
        tenantId: input.tenantId,
        batchId: input.item.batchId,
        entryId: round.entryId,
        subjectUserId: round.subjectUserId,
        instanceId: opened,
        because: 'rerouted',
      })
      rerouted += 1
    }

    return { returnedInReview, returnedApproved, rerouted, keptOnOldPolicy }
  })
