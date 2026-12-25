import { Clock, Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { lockBatch } from '../batch/db.ts'
import { bumpParticipantAttention } from '../entry/attention-db.ts'
import { entryOf, insertEntryEvent, setEntryState } from '../entry/db.ts'
import { participantOf } from '../entry/participant-db.ts'
import { insertReviewEvent } from '../entry/round-db.ts'
import { announce } from '../live/events.ts'
import { currentRecognitionOf, insertRecognition } from '../scoring/recognition-db.ts'
import { recognitionHash } from '../scoring/recognition.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { completeInstance, instanceOf } from './db.ts'
import { nextDeadlineAt, overdueAsks, overdueClaims } from './overdue-db.ts'
import { supersedeOpenPanels } from './panel-db.ts'
import { OVERDUE_REASON } from './reasons.ts'
import {
  closeSupplementRequest,
  setInstanceSupplementState,
  supplementRequestOf,
} from './supplement-db.ts'

// What becomes of a claim whose owner let the time they were given run out
// (assessment-design §32.120 ③).
//
// A first review cannot go on without what it asked for, and a claim sent
// back was not put right: both are refused, by the system and in its own
// words, and the refusal can be appealed once like any other. A round that is
// reconsidering a decision already made ends with that decision standing -
// nothing that was approved is taken away because an answer came too late.

/** how many of each one sweep takes; what is left is taken by the next */
const SWEEP_LIMIT = 200

export interface OverdueReport {
  /** asks that ran out, each with the round that was waiting on it */
  readonly asks: number
  /** claims sent back that were not handed in again in time */
  readonly claims: number
}

export interface OverdueMethods {
  /** when the next time given runs out; null while nobody has been given any */
  readonly nextDeadline: Effect.Effect<number | null>
  /** ends whatever has run out of time by now */
  readonly sweepOverdue: Effect.Effect<OverdueReport>
}

/**
 * One ask that ran out, and the round that was waiting on it.
 *
 * Read again under the lock: an answer may have been given, or the round
 * ended, since the sweep looked.
 */
const endOverdueAsk = (tenantId: string, batchId: string, requestId: string, now: number) =>
  Effect.gen(function* () {
    const locked = yield* lockBatch(tenantId, batchId, null)
    if (!locked || locked.status !== 'active') return false
    const request = yield* supplementRequestOf(tenantId, requestId)
    if (request === null || request.status !== 'open') return false
    if (request.dueAt === null || request.dueAt > now) return false
    const round = yield* instanceOf(tenantId, request.reviewInstanceId)
    if (round === null || round.state !== 'awaiting_supplement') return false
    const participant = yield* participantOf(tenantId, batchId, round.participantId)
    if (participant === null || participant.status !== 'active') return false
    const entry = yield* entryOf(tenantId, round.entryId)
    if (entry === null || entry.currentReviewInstanceId !== round.id) return false

    if (!(yield* closeSupplementRequest({ tenantId, requestId, outcome: 'overdue' }))) return false
    yield* setInstanceSupplementState({
      tenantId,
      instanceId: round.id,
      from: 'awaiting_supplement',
      to: 'active',
    })
    // A first review leaves its claim at `in_review` and any other round
    // leaves it where it stood (§32.21), so what the claim says is what this
    // round was about, however often it was re-routed.
    const outcome = entry.status === 'approved' ? 'approved' : 'rejected'
    const standing = outcome === 'approved' ? yield* currentRecognitionOf(tenantId, entry.id) : null
    yield* supersedeOpenPanels(tenantId, round.id)
    if (!(yield* completeInstance({ tenantId, instanceId: round.id, outcome }))) {
      return yield* Effect.die(new Error(`round ${round.id} was waiting and could not be ended`))
    }
    const eventId = yield* insertReviewEvent({
      tenantId,
      reviewInstanceId: round.id,
      kind: outcome,
      actorId: null,
      route: round.currentRoute,
      stageId: round.currentStageId,
      reason: OVERDUE_REASON,
      ...(standing === null
        ? {}
        : {
            recognitionPayload: standing.values,
            recognitionHash: recognitionHash(standing.values),
          }),
    })
    // The approval it leaves standing is written down as this round's own:
    // the round then reads as one that upheld it, and an appeal is spent.
    const recognitionId =
      standing === null
        ? undefined
        : yield* insertRecognition({
            tenantId,
            batchId,
            entryId: entry.id,
            entryRevisionId: standing.entryRevisionId,
            itemId: entry.itemId,
            itemRevisionId: standing.itemRevisionId,
            values: standing.values,
            source: 'review',
            createdBy: null,
            reviewInstanceId: round.id,
            reviewEventId: eventId,
            supersedesId: standing.id,
          })
    const moved = yield* setEntryState({
      tenantId,
      entryId: entry.id,
      from: ['in_review', 'approved', 'rejected'],
      atRound: round.id,
      to: outcome,
      ...(recognitionId === undefined ? {} : { currentRecognitionId: recognitionId }),
    })
    if (!moved) return yield* Effect.die(new Error(`claim ${entry.id} left its round unended`))
    yield* bumpParticipantAttention(tenantId, entry.id)
    yield* announce(tenantId, batchId, [
      { kind: 'review-instance-changed' },
      { kind: 'review-inbox-changed' },
      { kind: 'entries-changed', subjectUserId: round.subjectUserId },
      { kind: 'result-changed', subjectUserId: round.subjectUserId },
    ])
    return true
  })

/**
 * One claim sent back that was not handed in again in time.
 *
 * It is refused as it was last handed in: a version begun since and never
 * sent stays in its history, and is not what the refusal, or an appeal of it,
 * is about.
 */
const endOverdueClaim = (tenantId: string, batchId: string, entryId: string, now: number) =>
  Effect.gen(function* () {
    const locked = yield* lockBatch(tenantId, batchId, null)
    if (!locked || locked.status !== 'active') return false
    const entry = yield* entryOf(tenantId, entryId)
    if (entry === null || entry.reviseBy === null || entry.reviseBy > now) return false
    const participant = yield* participantOf(tenantId, batchId, entry.participantId)
    if (participant === null || participant.status !== 'active') return false
    const moved = yield* setEntryState({
      tenantId,
      entryId,
      from: ['needs_revision', 'draft'],
      to: 'rejected',
      ...(entry.lastSubmittedRevisionId === null
        ? {}
        : { currentRevisionId: entry.lastSubmittedRevisionId }),
      currentReviewInstanceId: null,
    })
    if (!moved) return false
    yield* insertEntryEvent({
      tenantId,
      entryId,
      kind: 'revision-overdue',
      actorId: null,
      reason: OVERDUE_REASON.label,
    })
    yield* bumpParticipantAttention(tenantId, entryId)
    yield* announce(tenantId, batchId, [
      { kind: 'entries-changed', subjectUserId: participant.userId },
      { kind: 'result-changed', subjectUserId: participant.userId },
    ])
    return true
  })

export const makeOverdueMethods = ({ withDb }: ServiceContext): OverdueMethods => {
  // One transaction for each, so that one that cannot be ended costs itself
  // and nothing after it: said by name, and looked at again next time.
  const each = <Row extends { tenantId: string; batchId: string; id: string }>(
    rows: readonly Row[],
    end: (row: Row) => ReturnType<typeof endOverdueAsk>,
  ) =>
    Effect.gen(function* () {
      let ended = 0
      for (const row of rows) {
        const done = yield* dieQuery(withDb(transaction(end(row)))).pipe(
          Effect.catchCause((cause) =>
            Effect.logError('a claim that ran out of time could not be ended', cause).pipe(
              Effect.annotateLogs({ tenantId: row.tenantId, batchId: row.batchId, id: row.id }),
              Effect.as(false),
            ),
          ),
        )
        if (done) ended += 1
      }
      return ended
    })

  return {
    nextDeadline: dieQuery(withDb(nextDeadlineAt)).pipe(Effect.withSpan('Assessment.nextDeadline')),

    sweepOverdue: Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const asks = yield* dieQuery(withDb(overdueAsks(now, SWEEP_LIMIT)))
      const claims = yield* dieQuery(withDb(overdueClaims(now, SWEEP_LIMIT)))
      return {
        asks: yield* each(asks, (row) => endOverdueAsk(row.tenantId, row.batchId, row.id, now)),
        claims: yield* each(claims, (row) =>
          endOverdueClaim(row.tenantId, row.batchId, row.id, now),
        ),
      }
    }).pipe(Effect.withSpan('Assessment.sweepOverdue')),
  }
}
