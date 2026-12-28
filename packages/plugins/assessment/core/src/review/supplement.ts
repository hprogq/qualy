import { Clock, Effect, Result } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { lockBatch, lockTenant } from '../batch/db.ts'
import { entryAttachmentHistory, lockAttachments } from '../entry/db.ts'
import { insertReviewEvent } from '../entry/round-db.ts'
import {
  BatchReadOnly,
  EntryActionRefused,
  EntryPayloadInvalid,
  ReviewConflict,
  ReviewNotFound,
} from '../errors.ts'
import { isUuid } from '../item/uuid.ts'
import { announce } from '../live/events.ts'
import { activeParticipantByUser } from '../roster/db.ts'
import { isPanelStage, stageArrival, stageById } from './chain.ts'
import { instanceOf, setInstanceState } from './db.ts'
import { deadlineFor } from './deadline.ts'
import { refuse, type ReviewDeps } from './deps.ts'
import type { ReviewDetail } from './detail.ts'
import { createPanel, openPanelOf, supersedeOpenPanels, votesOfPanel } from './panel-db.ts'
import type { ReviewStanding } from './standing.ts'
import {
  closeSupplementRequest,
  insertSupplementAttachments,
  insertSupplementRequest,
  insertSupplementResponse,
  nextSupplementNo,
  setInstanceSupplementState,
  supplementAttachmentHistory,
  supplementRequestOf,
  type SupplementRequirement,
} from './supplement-db.ts'
import type { ResponseWithin } from './terms.ts'
import { reviewersVeiled } from './veil.ts'
import type { ReviewDetailView } from './views.ts'

// Asking for more material and getting it.

export interface SupplementMethods {
  readonly requestSupplement: (
    tenantId: string,
    instanceId: string,
    input: {
      instructions: string
      expectedStage: { readonly route: 'normal' | 'escalation'; readonly stageId: string }
      requirements: readonly { label: string; kind: 'text' | 'file'; required: boolean }[]
      /** how long whoever filed has to answer (§32.120); null where the round sets no deadlines */
      within: ResponseWithin | null
    },
    as: Principal,
  ) => Effect.Effect<
    ReviewDetailView,
    ReviewNotFound | ReviewConflict | BatchReadOnly | EntryActionRefused | EntryPayloadInvalid
  >
  readonly cancelSupplement: (
    tenantId: string,
    requestId: string,
    as: Principal,
  ) => Effect.Effect<
    ReviewDetailView,
    ReviewNotFound | ReviewConflict | BatchReadOnly | EntryActionRefused
  >
  readonly answerSupplement: (
    tenantId: string,
    requestId: string,
    input: { payload: unknown },
    as: Principal,
  ) => Effect.Effect<
    ReviewDetailView,
    ReviewNotFound | ReviewConflict | BatchReadOnly | EntryActionRefused | EntryPayloadInvalid
  >
}

export const makeSupplementMethods = (
  deps: ReviewDeps,
  { assembleDetail }: ReviewDetail,
  { requireJudge }: ReviewStanding,
): SupplementMethods => {
  const { withDb } = deps

  const MOST_REQUIREMENTS = 8

  const TEXT_MOST = 2000

  const FILES_MOST = 10

  /**
   * The supplement's files, held to storage's facts and bound in the
   * caller's transaction. The short form of the entry service's
   * bindAttachments, minus the per-field accept and size rules the
   * restricted builder cannot express: a staged file must be the actor's
   * own, a bound one may only be cited again inside this claim's own story,
   * nothing retired is cited anew.
   */
  const bindSupplementFiles = (input: {
    tenantId: string
    entryId: string
    actorId: string
    refs: readonly { field: string; attachmentId: string }[]
  }) =>
    Effect.gen(function* () {
      const issues: { field: string; reason: string }[] = []
      const counted = new Map<string, number>()
      for (const ref of input.refs) {
        counted.set(ref.attachmentId, (counted.get(ref.attachmentId) ?? 0) + 1)
      }
      for (const ref of input.refs) {
        if ((counted.get(ref.attachmentId) ?? 0) > 1) {
          issues.push({ field: ref.field, reason: 'duplicate-attachment' })
        }
      }
      if (issues.length > 0) return yield* new EntryPayloadInvalid({ issues })
      yield* lockAttachments(
        input.tenantId,
        input.refs.map((ref) => ref.attachmentId),
      )
      const history = yield* entryAttachmentHistory(input.tenantId, input.entryId)
      const supplementHistory = yield* supplementAttachmentHistory(input.tenantId, input.entryId)
      const toBind: { attachmentId: string; ownerUserId: string }[] = []
      for (const ref of input.refs) {
        const meta = yield* Effect.result(
          deps.storage.metadata({ tenantId: input.tenantId, attachmentId: ref.attachmentId }),
        )
        if (Result.isFailure(meta)) {
          issues.push({ field: ref.field, reason: 'attachment-not-found' })
          continue
        }
        const attachment = meta.success
        if (attachment.status === 'retired') {
          issues.push({ field: ref.field, reason: 'attachment-retired' })
          continue
        }
        if (attachment.status === 'bound') {
          if (!history.has(ref.attachmentId) && !supplementHistory.has(ref.attachmentId)) {
            issues.push({ field: ref.field, reason: 'attachment-cross-entry' })
          }
          continue
        }
        if (attachment.ownerUserId !== input.actorId) {
          issues.push({ field: ref.field, reason: 'attachment-not-yours' })
          continue
        }
        toBind.push({ attachmentId: ref.attachmentId, ownerUserId: attachment.ownerUserId })
      }
      if (issues.length > 0) return yield* new EntryPayloadInvalid({ issues })
      for (const target of toBind) {
        const bound = yield* Effect.result(
          deps.storage.bind({
            tenantId: input.tenantId,
            attachmentId: target.attachmentId,
            ownerUserId: target.ownerUserId,
          }),
        )
        if (Result.isFailure(bound)) {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: '', reason: 'attachment-unavailable' }],
          })
        }
      }
    })

  /**
   * Asking the person who filed for more backing, without moving the round.
   *
   * The boundary (§32.65 ⑤): changing WHAT was claimed goes through a
   * rejection and a new revision; adding to WHY it should be believed goes
   * through here, and the judged revision never changes. The asks are a
   * deliberately small builder - text and file, nothing else - so a
   * supplement cannot grow into a second form the filing was not written
   * under. The round steps aside into awaiting_supplement, which is what
   * takes it out of everybody's queue while it waits.
   */
  const requestSupplement: SupplementMethods['requestSupplement'] = Effect.fn(
    'Assessment.requestSupplement',
  )(function* (tenantId, instanceId, input, as) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          // where the round lives, and nothing else: a round never changes
          // batch, so this is safe to lock by and safe to be stale about
          const located = yield* instanceOf(tenantId, instanceId)
          if (located === null) return yield* new ReviewNotFound()
          const locked = yield* lockBatch(tenantId, located.batchId, as)
          if (locked!.status === 'archived') return yield* new BatchReadOnly()
          // Read again under the lock, and require both current authority and
          // the step the reviewer saw. A late request must not pause a later
          // step, even if the same reviewer is also eligible to act there.
          const row = yield* instanceOf(tenantId, instanceId)
          if (row === null) return yield* new ReviewNotFound()
          yield* requireJudge(tenantId, row, as, 'supplement-request')
          if (
            row.currentRoute !== input.expectedStage.route ||
            row.currentStageId !== input.expectedStage.stageId
          ) {
            return yield* refuse('supplement-request', 'review-stage-changed')
          }
          const gate = yield* deps.reviewGate(tenantId, row.batchId)
          if (!gate.allowed) return yield* refuse('supplement-request', gate.reason)
          if (row.state !== 'active') {
            return yield* refuse(
              'supplement-request',
              row.state === 'awaiting_supplement' ? 'supplement-already-open' : 'review-not-open',
            )
          }
          const instructions = input.instructions.trim()
          const issues: { field: string; reason: string }[] = []
          if (instructions === '') issues.push({ field: 'instructions', reason: 'required' })
          if (input.requirements.length === 0) {
            issues.push({ field: 'requirements', reason: 'required' })
          }
          if (input.requirements.length > MOST_REQUIREMENTS) {
            // one line for the list, not one more per piece it carries
            issues.push({ field: 'requirements', reason: 'too-many' })
            return yield* new EntryPayloadInvalid({ issues })
          }
          // keys are the server's: positional, stable for the answer to name
          const requirements: SupplementRequirement[] = input.requirements.map((asked, index) => ({
            key: `f${index + 1}`,
            label: asked.label.trim(),
            kind: asked.kind,
            required: asked.required,
          }))
          for (const [index, asked] of requirements.entries()) {
            if (asked.label === '') {
              issues.push({ field: `requirements.${index}.label`, reason: 'required' })
            }
          }
          if (issues.length > 0) return yield* new EntryPayloadInvalid({ issues })
          const dueAt = yield* deadlineFor({
            tenantId,
            batchId: row.batchId,
            action: 'supplement-request',
            within: input.within,
          })
          // the state flip is the race gate: only one ask can pause the round
          const paused = yield* setInstanceSupplementState({
            tenantId,
            instanceId,
            from: 'active',
            to: 'awaiting_supplement',
          })
          if (!paused) return yield* new ReviewConflict()
          const requestNo = yield* nextSupplementNo(tenantId, instanceId)
          yield* insertSupplementRequest({
            tenantId,
            reviewInstanceId: instanceId,
            requestNo,
            requestedBy: as.userId,
            instructions,
            requirements,
            dueAt,
          })
          yield* insertReviewEvent({
            tenantId,
            reviewInstanceId: instanceId,
            kind: 'supplement-requested',
            actorId: as.userId,
            route: row.currentRoute,
            stageId: row.currentStageId,
            comment: instructions,
          })
          yield* announce(tenantId, row.batchId, [
            { kind: 'review-instance-changed' },
            { kind: 'review-inbox-changed' },
            { kind: 'entries-changed', subjectUserId: row.subjectUserId },
          ])
          const written = (yield* instanceOf(tenantId, instanceId))!
          return yield* assembleDetail(tenantId, written, {
            canDecide: false,
            resolveReviewers: false,
            canCancelSupplement: true,
          })
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  /** taking the ask back: the round returns to the queue as it stood */
  const cancelSupplement: SupplementMethods['cancelSupplement'] = Effect.fn(
    'Assessment.cancelSupplement',
  )(function* (tenantId, requestId, as) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const found = yield* supplementRequestOf(tenantId, requestId)
          if (found === null) return yield* new ReviewNotFound()
          const located = yield* instanceOf(tenantId, found.reviewInstanceId)
          if (located === null) return yield* new ReviewNotFound()
          const locked = yield* lockBatch(tenantId, located.batchId, as)
          // Batch denies and organization-side revocations are separate
          // writes. Join both in batch-then-tenant order before reading the
          // request or the reviewer's current authority: neither may be
          // borrowed from before this cancellation waited for its turn.
          yield* lockTenant(tenantId)
          const request = yield* supplementRequestOf(tenantId, requestId)
          const row =
            request === null ? null : yield* instanceOf(tenantId, request.reviewInstanceId)
          if (request === null || row === null) return yield* new ReviewNotFound()
          // the ask belongs to whoever sent it (§32.70): a colleague at the
          // same stage may not unsay it, and an administrator who wants it
          // gone intervenes as an administrator, not as its reviewer
          if (request.requestedBy !== as.userId) {
            return yield* refuse('supplement-cancel', 'not-requester')
          }
          yield* requireJudge(tenantId, row, as, 'supplement-cancel')
          if (locked!.status === 'archived') return yield* new BatchReadOnly()
          const gate = yield* deps.reviewGate(tenantId, row.batchId)
          if (!gate.allowed) return yield* refuse('supplement-cancel', gate.reason)
          if (request.status !== 'open' || row.state !== 'awaiting_supplement') {
            return yield* refuse('supplement-cancel', 'request-not-open')
          }
          const closed = yield* closeSupplementRequest({
            tenantId,
            requestId,
            outcome: 'cancelled',
            cancelledBy: as.userId,
          })
          if (!closed) return yield* new ReviewConflict()
          const resumed = yield* setInstanceSupplementState({
            tenantId,
            instanceId: row.id,
            from: 'awaiting_supplement',
            to: 'active',
          })
          if (!resumed) return yield* new ReviewConflict()
          yield* insertReviewEvent({
            tenantId,
            reviewInstanceId: row.id,
            kind: 'supplement-cancelled',
            actorId: as.userId,
            route: row.currentRoute,
            stageId: row.currentStageId,
          })
          yield* announce(tenantId, row.batchId, [
            { kind: 'review-instance-changed' },
            { kind: 'review-inbox-changed' },
            { kind: 'entries-changed', subjectUserId: row.subjectUserId },
          ])
          const written = (yield* instanceOf(tenantId, row.id))!
          return yield* assembleDetail(tenantId, written, {
            canDecide: true,
            resolveReviewers: false,
          })
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  /**
   * The answer. Only the entry's own subject gives it, and the open request
   * is their whole standing to do so - deliberately no phase gate, because a
   * round that paused itself to ask must not have the answer locked out by
   * whatever the calendar did since. The original revision is never touched:
   * the answer lives beside it, on the round that asked.
   */
  const answerSupplement: SupplementMethods['answerSupplement'] = Effect.fn(
    'Assessment.answerSupplement',
  )(function* (tenantId, requestId, input, as) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          // the first read only locates and admits; every judgement about
          // STATE waits for the re-read under the lock
          const found = yield* supplementRequestOf(tenantId, requestId)
          if (found === null) return yield* new ReviewNotFound()
          const first = yield* instanceOf(tenantId, found.reviewInstanceId)
          if (first === null) return yield* new ReviewNotFound()
          if (first.subjectUserId !== as.userId) {
            // same admission rule as appealing: an administrator is told the
            // act is not theirs, a stranger learns nothing
            const admin = yield* deps.rosterReach(as, tenantId, first.batchId)
            if (!admin) return yield* new ReviewNotFound()
            return yield* refuse('supplement-answer', 'not-your-entry')
          }
          // The answer's shape, ahead of the lock and of anything the round
          // is doing: a keyed record, with no more pieces than an ask can
          // have. Said in one line, because the key walk below would
          // otherwise report a string character by character and an array
          // element by element.
          const sent = input.payload ?? {}
          if (typeof sent !== 'object' || Array.isArray(sent)) {
            return yield* new EntryPayloadInvalid({
              issues: [{ field: '', reason: 'unreadable' }],
            })
          }
          if (Object.keys(sent).length > MOST_REQUIREMENTS) {
            return yield* new EntryPayloadInvalid({ issues: [{ field: '', reason: 'too-many' }] })
          }
          const locked = yield* lockBatch(tenantId, first.batchId, as)
          if (locked!.status === 'archived') return yield* new BatchReadOnly()
          // Read it again, and judge from this one: between the first read
          // and the lock another tab can have answered the same ask and
          // committed. Judging from the stale copy sent the loser into the
          // unique response index - a defect - where the answer is simply
          // that the request is no longer open.
          const request = yield* supplementRequestOf(tenantId, requestId)
          const row =
            request === null ? null : yield* instanceOf(tenantId, request.reviewInstanceId)
          if (request === null || row === null) return yield* new ReviewNotFound()
          if (request.status !== 'open' || row.state !== 'awaiting_supplement') {
            return yield* refuse('supplement-answer', 'request-not-open')
          }
          // too late, whether or not the sweep has written that down yet
          const now = yield* Clock.currentTimeMillis
          if (request.dueAt !== null && now >= request.dueAt) {
            return yield* refuse('supplement-answer', 'request-overdue')
          }
          // no phase gate, but still a participant's act: somebody taken off
          // the roster answers nothing, read under the same lock that orders
          // the exclusion
          if ((yield* activeParticipantByUser(tenantId, row.batchId, as.userId)) === null) {
            return yield* refuse('supplement-answer', 'participant-not-active')
          }
          // a contract this build cannot read is not a contract it may
          // judge completeness against: answering fails closed rather than
          // closing the request around asks it silently dropped
          const asks = request.requirements
          if (asks === null) {
            return yield* refuse('supplement-answer', 'requirements-unreadable')
          }
          // the answer held to the ask: exactly the asked-for pieces
          const record = sent as Record<string, unknown>
          const issues: { field: string; reason: string }[] = []
          const known = new Set(asks.map((asked) => asked.key))
          for (const key of Object.keys(record)) {
            if (!known.has(key)) issues.push({ field: key, reason: 'not-asked' })
          }
          const normalized: Record<string, string | readonly string[]> = {}
          const refs: { field: string; attachmentId: string }[] = []
          for (const asked of asks) {
            const value = record[asked.key]
            if (asked.kind === 'text') {
              if (value !== undefined && typeof value !== 'string') {
                issues.push({ field: asked.key, reason: 'unreadable' })
                continue
              }
              const text = typeof value === 'string' ? value.trim() : ''
              if (text === '') {
                if (asked.required) issues.push({ field: asked.key, reason: 'required' })
                continue
              }
              if (text.length > TEXT_MOST) {
                issues.push({ field: asked.key, reason: 'too-long' })
                continue
              }
              normalized[asked.key] = text
            } else {
              if (
                value !== undefined &&
                (!Array.isArray(value) || value.some((one) => typeof one !== 'string'))
              ) {
                issues.push({ field: asked.key, reason: 'unreadable' })
                continue
              }
              const cited = Array.isArray(value) ? (value as readonly string[]) : []
              if (cited.length === 0) {
                if (asked.required) issues.push({ field: asked.key, reason: 'required' })
                continue
              }
              if (cited.length > FILES_MOST) {
                issues.push({ field: asked.key, reason: 'too-many' })
                continue
              }
              // the payload is whatever the caller sent, and these become an
              // array literal the lock casts to uuid[]. An id that is not one
              // arrives as a database fault instead of a refusal about the
              // answer.
              if (!cited.every(isUuid)) {
                issues.push({ field: asked.key, reason: 'unreadable' })
                continue
              }
              normalized[asked.key] = cited
              refs.push(...cited.map((attachmentId) => ({ field: asked.key, attachmentId })))
            }
          }
          if (issues.length > 0) return yield* new EntryPayloadInvalid({ issues })
          yield* bindSupplementFiles({
            tenantId,
            entryId: row.entryId,
            actorId: as.userId,
            refs,
          })
          const responseId = yield* insertSupplementResponse({
            tenantId,
            requestId,
            payload: normalized,
            respondedBy: as.userId,
          })
          yield* insertSupplementAttachments({
            tenantId,
            responseId,
            attachmentIds: refs.map((ref) => ref.attachmentId),
          })
          const closed = yield* closeSupplementRequest({
            tenantId,
            requestId,
            outcome: 'answered',
          })
          if (!closed) return yield* new ReviewConflict()
          // back into the queue it left; if its stage emptied meanwhile the
          // patrol writes it blocked, the same as any other active round
          const resumed = yield* setInstanceSupplementState({
            tenantId,
            instanceId: row.id,
            from: 'awaiting_supplement',
            to: 'active',
          })
          if (!resumed) return yield* new ReviewConflict()
          yield* insertReviewEvent({
            tenantId,
            reviewInstanceId: row.id,
            kind: 'supplement-submitted',
            actorId: as.userId,
            route: row.currentRoute,
            stageId: row.currentStageId,
          })
          yield* deps.arrived({
            tenantId,
            batchId: row.batchId,
            entryId: row.entryId,
            subjectUserId: row.subjectUserId,
            instanceId: row.id,
            because: 'added',
          })
          // A sitting judges one body of evidence, and the answer changed
          // it: ballots already cast no longer speak to what is on the
          // table. The sitting dissolves - its votes stay as history that
          // counted for nothing - and a fresh one is constituted from
          // whoever is eligible now, which is usually the same people,
          // asked again (§32.66). A sitting nobody had voted in carries on.
          const here = stageById(row.effectivePolicy, row.currentRoute, row.currentStageId)
          if (here !== null && isPanelStage(here)) {
            const panel = yield* openPanelOf(tenantId, row.id)
            if (panel !== null && (yield* votesOfPanel(tenantId, panel.id)).length > 0) {
              yield* supersedeOpenPanels(tenantId, row.id)
              const arrived = yield* stageArrival({
                tenantId,
                batchId: row.batchId,
                stage: here,
                subjectUserId: row.subjectUserId,
                actorId: row.actorId,
                excludeJudgedOfInstanceId: row.id,
              })
              if (arrived.state === 'active') {
                yield* createPanel({
                  tenantId,
                  reviewInstanceId: row.id,
                  route: here.route,
                  stageId: here.id,
                  members: arrived.eligible,
                })
              } else {
                const parked = yield* setInstanceState({
                  tenantId,
                  instanceId: row.id,
                  from: 'active',
                  to: 'blocked',
                  blockedReason: arrived.blockedReason,
                })
                if (parked) {
                  yield* insertReviewEvent({
                    tenantId,
                    reviewInstanceId: row.id,
                    kind: 'assignee-not-found',
                    actorId: null,
                    route: here.route,
                    stageId: here.id,
                  })
                }
              }
            }
          }
          yield* announce(tenantId, row.batchId, [
            { kind: 'review-instance-changed' },
            { kind: 'review-inbox-changed' },
            { kind: 'entries-changed', subjectUserId: row.subjectUserId },
          ])
          const written = (yield* instanceOf(tenantId, row.id))!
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
  })

  return {
    requestSupplement,

    cancelSupplement,

    answerSupplement,
  }
}
