import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { effectiveEntryCounts } from '../administrative-import/db.ts'
import { lockBatch, oneBatch } from '../batch/db.ts'
import {
  recordAdministrativeEntriesTx,
  voidAdministrativeEntryTx,
} from '../entry/administrative-write.ts'
import { bindCitedAttachments } from '../entry/bind-attachments.ts'
import { refreshEntryStatistics, STATISTICS_REFRESH_AT } from '../entry/db.ts'
import { entryRefusalOf, NOTHING_HELD } from '../entry/limit.ts'
import {
  AdministrativeRecordFilesNotShareable,
  AdministrativeRecordNotFound,
  AdministrativeRecordRefused,
  AdministrativeRecordTargetsChanged,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { itemOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { resolveRecordTargets } from '../roster/db.ts'
import { proveSettlements } from '../scoring/failure-boundary.ts'
import {
  insertRecordOperation,
  insertRecordOperationEvent,
  insertRecordOperationRows,
  operationOf,
  operationOfPress,
  reversalCandidatesOfOperation,
} from './db.ts'
import { recordDb, type RecordJudging } from './judging.ts'
import {
  type AdministrativeRecordCommit,
  type AdministrativeRecordDeps,
  fingerprintOf,
  MAX_RECORD_TARGETS,
} from './model.ts'

// Making a record, and taking it back.

export interface Recording {
  /** the act itself, all of it or none of it */
  readonly recordAdministrativeBatch: (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordCommit,
    as: Principal,
  ) => Effect.Effect<
    { operationId: string; recordedCount: number },
    | BatchNotFound
    | BatchReadOnly
    | AccessDenied
    | ItemNotFound
    | ItemRevisionConflict
    | DeterminationRefused
    | EntryPayloadInvalid
    | ScoringUnavailable
    | AdministrativeRecordTargetsChanged
    | AdministrativeRecordFilesNotShareable
    | AdministrativeRecordRefused,
    ScoringRuntimeCatalog
  >
  /** taking a whole act back, along the rows it actually wrote */
  readonly reverseAdministrativeRecord: (
    tenantId: string,
    operationId: string,
    input: { reason: string },
    as: Principal,
  ) => Effect.Effect<
    { affectedCount: number },
    AdministrativeRecordNotFound | BatchReadOnly | EntryActionRefused | AdministrativeRecordRefused
  >
}

export const makeRecording = (
  deps: AdministrativeRecordDeps,
  { shapeOf, judgedUnder }: RecordJudging,
): Recording => {
  const withDb = recordDb(deps)

  /**
   * The act, written - all of it or none of it.
   *
   * Everything the preview decided is decided again here, because between
   * looking and pressing somebody can join the round, leave it, reach their
   * limit, or close the phase. Two different things are being checked and
   * they are not interchangeable:
   *
   * The fingerprint asks whether these are the same PEOPLE that were
   * confirmed. It is compared against the set resolved now, minus whoever
   * the caller knowingly dropped - which is why the exclusions travel with
   * the request. Without them the server could not tell a person the caller
   * removed from a person the roster removed, and a target that stopped
   * being blocked would quietly rejoin an act nobody confirmed them into.
   *
   * The per-person checks ask whether those people can still be recorded on
   * NOW. A set that is unchanged but no longer writable fails here rather
   * than at the hash, and fails whole: a partial act would leave the
   * recorder unable to say which half happened.
   */
  const record = Effect.fn('Assessment.recordAdministrativeBatch')(function* (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordCommit,
    as: Principal,
  ) {
    const runtime = yield* ScoringRuntimeCatalog
    const shape = yield* shapeOf(tenantId, batchId, input, as)

    // proven outside the transaction and exactly once, as in the preview:
    // one determination reaches everybody here
    const proven = yield* proveSettlements(
      runtime,
      {
        tenantId,
        batchId,
        itemId: shape.item.id,
        revisionId: shape.revision.id,
        plan: shape.plan,
      },
      [shape.determination],
    )
    const answer = proven.get(hashCanonicalJson(shape.determination))
    if (answer !== undefined && 'refused' in answer) {
      return yield* new DeterminationRefused({
        itemId: shape.item.id,
        reason: answer.refused.reason,
      })
    }

    const written = yield* withDb(
      transaction(
        Effect.gen(function* () {
          // nothing read before the lock may be trusted: a batch can be
          // archived between the resolve and the write
          const locked = yield* lockBatch(tenantId, batchId, as)
          if (!locked) return yield* new BatchNotFound()
          if (locked.status === 'archived') return yield* new BatchReadOnly()

          // One press, one act - answered with the act it already became
          // rather than refused. Nothing else can notice the repeat: the
          // fingerprint is unchanged by the first press succeeding, and a
          // question with no per-person ceiling happily takes a second
          // finding on everybody.
          const already = yield* operationOfPress({
            tenantId,
            batchId,
            idempotencyKey: input.idempotencyKey,
          })
          if (already !== null) return { ...already, replayed: true as const }

          // The question, again, on the locked connection: a new version or
          // a withdrawal committed between the shape and the lock leaves what
          // was judged outside answering a form nobody files against any
          // more, and the scorer would read those facts with a plan that
          // does not know them. A version is immutable, so the same one
          // still means the same plan and the same proof.
          const current = yield* itemOf(tenantId, shape.item.id)
          if (current === null || current.batchId !== batchId || current.status !== 'active') {
            return yield* new ItemNotFound()
          }
          if (current.currentRevisionId !== shape.revision.id) {
            return yield* new ItemRevisionConflict({
              itemId: current.id,
              currentRevisionId: current.currentRevisionId,
            })
          }
          const window = yield* oneBatch(tenantId, batchId)
          if (window === null) return yield* new BatchNotFound()
          const judged = yield* judgedUnder(shape, input, {
            materialRange: deps.parseRange(String(window.materialRange)),
          })

          // Who may be recorded on, and whether the phase still admits the
          // act: both on the locked connection, the way the import path
          // does it. Resolved before the lock they were a judgement about a
          // moment that had already passed - an authority withdrawn in
          // between, or a phase closed, still wrote the act.
          const found = yield* withDb(
            resolveRecordTargets(
              tenantId,
              batchId,
              input.target,
              { userId: as.userId, permissionCode: 'assessment.entry.record' },
              MAX_RECORD_TARGETS + 1,
            ),
          )
          // The ceiling is about the selection, so it is tested on what the
          // selection found. Tested after the exclusions instead, a larger
          // population simply came back cut off at the query's own limit and the
          // act settled on whoever happened to sort first - which is a silent
          // truncation dressed as a confirmed set.
          if (found.length > MAX_RECORD_TARGETS) {
            return yield* new AdministrativeRecordRefused({
              blocked: [{ participantId: '', reason: 'too-many-targets' }],
            })
          }
          const dropped = new Set(input.excludedParticipantIds ?? [])
          const targets = found.filter((one) => !dropped.has(one.id))
          const fingerprint = fingerprintOf(targets.map((one) => one.id))
          if (fingerprint !== input.expectedTargetFingerprint) {
            return yield* new AdministrativeRecordTargetsChanged({
              expected: input.expectedTargetFingerprint,
              actual: fingerprint,
              actualCount: targets.length,
            })
          }
          // one finding, one file, one entry: sharing an attachment across facts
          // is what §5.14 refuses, and this is the one door that could have done it
          if (shape.files.length > 0 && targets.length > 1) {
            return yield* new AdministrativeRecordFilesNotShareable({ targetCount: targets.length })
          }
          const gate = yield* deps.recordGate(as, batchId, shape.item.id)

          const held = yield* effectiveEntryCounts({
            tenantId,
            itemId: shape.item.id,
            participantIds: targets.map((one) => one.id),
          })
          const refused: { participantId: string; reason: string }[] = []
          for (const person of targets) {
            if (person.userId === as.userId) {
              refused.push({ participantId: person.id, reason: 'self-record-refused' })
              continue
            }
            const admitted = gate(person.id)
            if (!admitted.allowed) {
              refused.push({ participantId: person.id, reason: admitted.reason })
              continue
            }
            const full = entryRefusalOf(
              current.maxEntries,
              held.get(person.id) ?? NOTHING_HELD,
              'administrative',
            )
            if (full !== null) refused.push({ participantId: person.id, reason: full })
          }
          // one refusal and the transaction carries nothing: the act was
          // confirmed as a whole, so it happens as a whole
          if (refused.length > 0)
            return yield* new AdministrativeRecordRefused({ blocked: refused })

          // before the first revision cites them: recordAdministrativeEntriesTx
          // writes the citation and leaves binding to its caller. Files are
          // refused above one person, so this is one entry's worth.
          yield* bindCitedAttachments(deps.storage, {
            tenantId,
            entryId: null,
            actorId: as.userId,
            refs: shape.files,
          })

          // everybody at once: the batch is locked for as long as this takes
          const entries = yield* recordAdministrativeEntriesTx(
            targets.map((person) => ({
              tenantId,
              batchId,
              itemId: shape.item.id,
              itemRevisionId: shape.revision.id,
              participantId: person.id,
              subjectUserId: person.userId,
              actorUserId: as.userId,
              payload: judged.decoded,
              recognition: judged.determination,
              basis: input.basis.trim(),
              // settled in the product, not brought in on a file: the
              // number of people it reached does not change that (§32.78)
              source: 'record' as const,
              attachments: shape.files,
            })),
          )
          const rows = targets.map((person, index) => ({
            participantId: person.id,
            entryId: entries[index]!.entryId,
          }))

          const operationId = yield* insertRecordOperation({
            tenantId,
            batchId,
            idempotencyKey: input.idempotencyKey,
            itemId: shape.item.id,
            itemRevisionId: shape.revision.id,
            targetKind: input.target.kind,
            // history, never resolved again - what it says is how these
            // people were found, not who the act applies to
            targetSpec:
              input.target.kind === 'people'
                ? { participantIds: [...input.target.participantIds] }
                : {
                    orgNodeIds: [...input.target.orgNodeIds],
                    userTypeIds: [...input.target.userTypeIds],
                  },
            actorId: as.userId,
            recordedCount: rows.length,
          })
          yield* insertRecordOperationRows(tenantId, operationId, rows)
          // One wake-up for the whole act, not one per person: the unread
          // marks are already on each subject's own row, written as each
          // fact was, so what is left to say is "this round changed", once.
          yield* announce(tenantId, batchId, [
            { kind: 'entries-changed' },
            { kind: 'result-changed' },
          ])
          return { operationId, recordedCount: rows.length, replayed: false as const }
        }),
      ),
    )

    // many new facts at once: the planner's picture of the entry tables is
    // taken again once they are committed (entry/db.ts)
    if (!written.replayed && written.recordedCount >= STATISTICS_REFRESH_AT) {
      yield* deps
        .withDb(refreshEntryStatistics)
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning('could not refresh the entry statistics after a bulk record', cause),
          ),
        )
    }
    return { operationId: written.operationId, recordedCount: written.recordedCount }
  })

  /**
   * Taking a whole act back.
   *
   * It walks the rows this act actually wrote - never the selection that
   * found them. Resolving "class 1" again a month later would withdraw
   * findings from people who transferred in since and leave alone the ones
   * who left, which is precisely backwards (§32.78).
   *
   * All or nothing, with one exception that is not one: findings already
   * withdrawn singly are simply not candidates, exactly as an import's
   * reversal treats them. Everything still standing goes together or not at
   * all, and the authority asked is the authority of whoever is pressing
   * now, not of whoever recorded.
   */
  const reverse = Effect.fn('Assessment.reverseAdministrativeRecord')(function* (
    tenantId: string,
    operationId: string,
    input: { reason: string },
    as: Principal,
  ) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const act = yield* operationOf(tenantId, operationId)
          if (act === null) return yield* new AdministrativeRecordNotFound()
          const locked = yield* lockBatch(tenantId, act.batchId, as)
          if (!locked) return yield* new AdministrativeRecordNotFound()
          if (!(yield* deps.holdsRecord(tenantId, act.batchId, as.userId))) {
            return yield* new AdministrativeRecordNotFound()
          }
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          const reason = input.reason.trim()
          if (reason === '') {
            return yield* new EntryActionRefused({ action: 'abandon', reason: 'reason-required' })
          }

          const linked = yield* reversalCandidatesOfOperation(tenantId, operationId, {
            batchId: act.batchId,
            userId: as.userId,
          })
          const candidates = linked.filter((one) => one.status !== 'voided')
          // withdrawn one by one already, or withdrawn whole before: there is
          // nothing left to say, and saying nothing is not an event
          if (candidates.length === 0) return { affectedCount: 0 }

          const gate = yield* deps
            .recordGate(as, act.batchId, act.itemId)
            .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
          const refused: { participantId: string; reason: string }[] = []
          for (const one of candidates) {
            if (one.source !== 'record' && one.source !== 'import') {
              refused.push({ participantId: one.participantId, reason: 'entry-not-abandonable' })
              continue
            }
            if (!one.reached) {
              refused.push({ participantId: one.participantId, reason: 'participant-out-of-scope' })
              continue
            }
            if (one.participantUserId === as.userId) {
              refused.push({ participantId: one.participantId, reason: 'self-record-refused' })
              continue
            }
            const decision = gate(one.participantId)
            if (!decision.allowed) {
              refused.push({ participantId: one.participantId, reason: decision.reason })
            }
          }
          if (refused.length > 0)
            return yield* new AdministrativeRecordRefused({ blocked: refused })

          let cancelledReview = false
          for (const one of candidates) {
            const withdrawn = yield* voidAdministrativeEntryTx({
              tenantId,
              entryId: one.entryId,
              status: one.status,
              currentReviewInstanceId: one.currentReviewInstanceId,
              actorUserId: as.userId,
              reason,
            })
            if (!withdrawn.voided) {
              return yield* new AdministrativeRecordRefused({
                blocked: [{ participantId: one.participantId, reason: 'entry-not-abandonable' }],
              })
            }
            cancelledReview = cancelledReview || withdrawn.cancelledReview
          }
          // each entry's own event already says it was withdrawn; this is the
          // one line saying it was this act being taken back
          yield* insertRecordOperationEvent({
            tenantId,
            operationId,
            kind: 'reversed',
            actorId: as.userId,
            reason,
            affectedCount: candidates.length,
          })
          yield* announce(tenantId, act.batchId, [
            { kind: 'entries-changed' },
            { kind: 'result-changed' },
            ...(cancelledReview
              ? ([{ kind: 'review-inbox-changed' }, { kind: 'review-instance-changed' }] as const)
              : []),
          ])
          return { affectedCount: candidates.length }
        }),
      ),
    )
  })

  return {
    recordAdministrativeBatch: record,

    reverseAdministrativeRecord: reverse,
  }
}
