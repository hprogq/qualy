import { Effect, Result } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockBatch } from '../batch/db.ts'
import {
  type AdministrativeWrite,
  recordAdministrativeEntriesTx,
  voidAdministrativeEntryTx,
} from '../entry/administrative-write.ts'
import { refreshEntryStatistics, STATISTICS_REFRESH_AT } from '../entry/db.ts'
import { entryRefusalOf, heldWith, NOTHING_HELD } from '../entry/limit.ts'
import {
  AdministrativeImportBusy,
  AdministrativeImportInvalid,
  AdministrativeImportNotFound,
  AttachmentUnavailable,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { judgeRecognition } from '../scoring/recognition.ts'
import { dieQuery } from '../server/context.ts'
import {
  effectiveEntryCounts,
  importOf,
  importOfAttachment,
  insertImport,
  insertImportEvent,
  insertImportRows,
  resolveImportParticipants,
  reversalCandidatesOf,
} from './db.ts'
import type { AdministrativeImportDeps } from './deps.ts'
import { type ImportJudging, refusalOf } from './judging.ts'
import type { ImportQuestion } from './question.ts'
import type { ImportReach } from './reach.ts'
import type { AdministrativeImportPreview } from './views.ts'

// Importing a file, all of it or none of it, and taking it back.

export interface CommitMethods {
  /**
   * What a workbook would do, worked out and thrown away.
   *
   * Creates no import: an import is a thing that happened, and nothing has
   * happened yet. The file is re-read from the staged attachment rather
   * than taken from the browser, or the original kept as provenance and
   * the rows actually written are two different documents.
   */
  readonly previewAdministrativeImport: (
    tenantId: string,
    batchId: string,
    input: {
      attachmentId: string
      itemId: string
      expectedItemRevisionId: string
      defaultBasis?: string
    },
    as: Principal,
  ) => Effect.Effect<
    AdministrativeImportPreview,
    | BatchNotFound
    | ItemNotFound
    | ItemRevisionConflict
    | BatchReadOnly
    | EntryActionRefused
    | AttachmentUnavailable
    | AdministrativeImportInvalid
    | AdministrativeImportBusy
    | ScoringUnavailable
    | AccessDenied,
    ScoringRuntimeCatalog
  >
  /**
   * The import itself: every row, or none of them.
   *
   * The preview is a courtesy to whoever filled the file in, never an
   * authorization to write what it said - so the workbook is opened,
   * parsed and judged again here, and everything that could have moved
   * while it was being read is asked a second time under the batch lock.
   */
  readonly commitAdministrativeImport: (
    tenantId: string,
    batchId: string,
    input: {
      attachmentId: string
      itemId: string
      expectedItemRevisionId: string
      defaultBasis?: string
      confirmWarnings?: boolean
    },
    as: Principal,
  ) => Effect.Effect<
    { importId: string; importedCount: number },
    | BatchNotFound
    | ItemNotFound
    | ItemRevisionConflict
    | BatchReadOnly
    | EntryActionRefused
    | AttachmentUnavailable
    | AdministrativeImportInvalid
    | AdministrativeImportBusy
    | DeterminationRefused
    | ScoringUnavailable
    | AccessDenied,
    ScoringRuntimeCatalog
  >
  /**
   * Withdrawing everything an import created that is still in effect, all
   * of it or none.
   *
   * Only the facts the import's own rows point at: a fact recorded again by
   * hand after one of these was withdrawn is somebody's correction, and is
   * never reached by asking for "the current claim" of a person. Each
   * withdrawal is the single one, rule for rule; one that would be refused
   * refuses the whole reversal, and nothing moves.
   */
  readonly reverseAdministrativeImport: (
    tenantId: string,
    importId: string,
    input: { reason: string },
    as: Principal,
  ) => Effect.Effect<
    { affectedCount: number },
    AdministrativeImportNotFound | BatchReadOnly | EntryActionRefused | AdministrativeImportInvalid
  >
}

export const makeCommitMethods = (
  deps: AdministrativeImportDeps,
  { administrativeQuestion }: ImportQuestion,
  { visibleImport }: ImportReach,
  { previewOf }: ImportJudging,
): CommitMethods => {
  const { withDb, storage } = deps

  const previewAdministrativeImport: CommitMethods['previewAdministrativeImport'] = Effect.fn(
    'Assessment.previewAdministrativeImport',
  )(function* (tenantId, batchId, input, as) {
    const runtime = yield* ScoringRuntimeCatalog
    return yield* previewOf(tenantId, batchId, input, as, runtime)
  })

  const commitAdministrativeImport: CommitMethods['commitAdministrativeImport'] = Effect.fn(
    'Assessment.commitAdministrativeImport',
  )(function* (tenantId, batchId, input, as) {
    const runtime = yield* ScoringRuntimeCatalog
    // A second press after a lost response is answered with the import the
    // first one became, before the file is judged again: judged again, the
    // facts that press wrote count against the question's limit, and every
    // row of the import would be refused as already recorded. The check
    // under the lock below still decides a race between two presses.
    // Only for the batch and the question it went to: the same upload
    // named against another is judged like any other file, and refused
    // for what it is.
    const earlier = yield* dieQuery(
      withDb(importOfAttachment({ tenantId, attachmentId: input.attachmentId })),
    )
    if (earlier !== null && earlier.batchId === batchId && earlier.itemId === input.itemId) {
      const staged = yield* storage
        .metadata({ tenantId, attachmentId: input.attachmentId })
        .pipe(Effect.catch(() => Effect.fail(new AttachmentUnavailable())))
      if (staged.ownerUserId === as.userId) {
        // This is a read of the existing act, not another write. Require
        // today's recording authority without reapplying the phase or quota.
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const locked = yield* lockBatch(tenantId, batchId, as)
              if (!locked) return yield* new BatchNotFound()
              if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
                return yield* new EntryActionRefused({
                  action: 'import',
                  reason: 'permission-not-held',
                })
              }
              return { importId: earlier.importId, importedCount: earlier.importedCount }
            }),
          ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
        )
      }
    }
    // All outside any transaction: reading the file, judging it and
    // proving the arithmetic are the expensive parts, and none of them
    // may be done holding the batch lock.
    const judged = yield* previewOf(tenantId, batchId, input, as, runtime)
    if (judged.summary.errors > 0) {
      return yield* refusalOf(
        judged.rows.flatMap((row) =>
          row.issues
            .filter((one) => one.severity === 'error')
            .map((one) => ({ ...one, rowNo: row.rowNo })),
        ),
      )
    }
    if (judged.summary.rows === 0) {
      return yield* refusalOf([{ rowNo: null, field: null, severity: 'error', reason: 'no-rows' }])
    }
    // A file the server still has warnings about, that nobody confirmed,
    // is refused here rather than silently imported: the confirmation is
    // about what the SERVER read, not about what the browser drew.
    if (judged.summary.warnings > 0 && input.confirmWarnings !== true) {
      return yield* refusalOf(
        judged.rows.flatMap((row) =>
          row.issues
            .filter((one) => one.severity === 'warning')
            .map((one) => ({ ...one, rowNo: row.rowNo })),
        ),
      )
    }

    const meta = yield* storage
      .metadata({ tenantId, attachmentId: input.attachmentId })
      .pipe(Effect.catch(() => Effect.fail(new AttachmentUnavailable())))

    // Everything inside is deterministic writing plus the second look at
    // whatever could have moved while the file was being read.
    const done = yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* lockBatch(tenantId, batchId, as)
          if (!locked) return yield* new BatchNotFound()
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          // One upload, one import - answered with the import it already
          // became rather than refused. A lost response and a second press
          // is the ordinary way the same workbook arrives twice, and the
          // round must not end up carrying both sets of facts; binding the
          // file cannot say so, because binding an already-bound
          // attachment succeeds by design. Importing the same spreadsheet
          // again on purpose means uploading it again, which is a new
          // attachment and a new import.
          const already = yield* importOfAttachment({
            tenantId,
            attachmentId: input.attachmentId,
          })
          if (already !== null) {
            // an upload another import already holds is not this one's
            if (already.batchId !== batchId || already.itemId !== input.itemId) {
              return yield* new AttachmentUnavailable()
            }
            if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
              return yield* new EntryActionRefused({
                action: 'import',
                reason: 'permission-not-held',
              })
            }
            return { importId: already.importId, importedCount: already.importedCount }
          }
          // the question, again: a revision that moved while the reader
          // was filling in the file makes every determination in it
          // answer a question that no longer exists
          const ready = yield* administrativeQuestion(tenantId, input.itemId, as)
          if (ready.item.batchId !== batchId) return yield* new ItemNotFound()
          if (ready.revision.id !== input.expectedItemRevisionId) {
            return yield* new ItemRevisionConflict({
              itemId: ready.item.id,
              currentRevisionId: ready.item.currentRevisionId,
            })
          }
          // who the caller may still record on, how much room each of them
          // still has, and whether the phase still admits them: all read
          // again under the lock, because a scope can shrink, a quota can
          // fill and a phase can close while a file is open
          const numbers = [...new Set(judged.rows.map((row) => row.businessNo))]
          const found = yield* resolveImportParticipants({
            tenantId,
            batchId,
            actorId: as.userId,
            businessNos: numbers,
          })
          const byNumber = new Map(found.map((one) => [one.businessNo, one]))
          const held = yield* effectiveEntryCounts({
            tenantId,
            itemId: ready.item.id,
            participantIds: found.map((one) => one.participantId),
          })
          const gate = yield* deps
            .recordGate(as, batchId, ready.item.id)
            .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
          const takenHere = new Map<string, number>()

          // every row judged first, then all of them written at once: the
          // batch is locked for as long as this takes
          const accepted: {
            write: AdministrativeWrite
            sourceRowNo: number
            participantId: string
            businessNoSnapshot: string | null
            displayNameSnapshot: string | null
          }[] = []

          for (const row of judged.rows) {
            const person = byNumber.get(row.businessNo)
            const refuse = (field: string | null, reason: string) =>
              refusalOf([{ rowNo: row.rowNo, field, severity: 'error', reason }])
            // every refusal the first pass could have reached, asked
            // again; any of them now means nothing is written at all
            if (person === undefined) {
              return yield* refuse('businessNo', 'participant-not-found')
            }
            if (person.userId === as.userId) {
              return yield* refuse('businessNo', 'self-record-refused')
            }
            const admitted = gate(person.participantId)
            if (!admitted.allowed) return yield* refuse('businessNo', admitted.reason)
            const already = held.get(person.participantId)
            const here = takenHere.get(person.participantId) ?? 0
            const full = entryRefusalOf(
              ready.item.maxEntries,
              heldWith(already ?? NOTHING_HELD, 'administrative', here),
              'administrative',
            )
            if (full !== null) return yield* refuse(null, full)
            takenHere.set(person.participantId, here + 1)
            if (row.basis.trim() === '') return yield* refuse('basis', 'basis-required')
            // The round's material window, as it stands under the lock. A
            // narrowing is refused while a live fact falls outside the new
            // window, and it cannot see rows that are not written yet: a
            // file judged against the old window has to be judged against
            // the one the narrowing left. Pure reading, no calculator.
            const readable = yield* Effect.result(
              ready.driver.decodePayload(
                ready.revision.formConfig,
                row.payloadPreview,
                ready.context,
              ),
            )
            if (Result.isFailure(readable)) {
              const issue = readable.failure.issues[0]
              return yield* refuse(
                issue === undefined ? null : `evidence.${issue.field}`,
                issue?.reason ?? 'invalid',
              )
            }
            const outside = judgeRecognition(
              ready.plan.recognitionSchemas,
              row.recognitionPreview,
              ready.context.materialRange,
            )[0]
            if (outside !== undefined) {
              return yield* refuse(
                outside.recognitionId === ''
                  ? 'recognition'
                  : `recognition.${outside.recognitionId}`,
                outside.reason,
              )
            }

            accepted.push({
              write: {
                tenantId,
                batchId,
                itemId: ready.item.id,
                itemRevisionId: ready.revision.id,
                participantId: person.participantId,
                subjectUserId: person.userId,
                actorUserId: as.userId,
                payload: row.payloadPreview,
                // `{}` for a question that determines nothing, never
                // absent: an approved fact always carries a determination
                recognition: row.recognitionPreview,
                basis: row.basis,
                // the provenance of the fact and of its determination are
                // one thing: an import writes 'import' on both
                source: 'import',
                attachments: [],
              },
              sourceRowNo: row.rowNo,
              participantId: person.participantId,
              businessNoSnapshot: row.businessNo,
              displayNameSnapshot: row.displayNameFromFile || null,
            })
          }
          const entries = yield* recordAdministrativeEntriesTx(accepted.map((one) => one.write))
          const written = accepted.map((one, index) => ({
            sourceRowNo: one.sourceRowNo,
            participantId: one.participantId,
            entryId: entries[index]!.entryId,
            businessNoSnapshot: one.businessNoSnapshot,
            displayNameSnapshot: one.displayNameSnapshot,
          }))

          // the original file enters history in the same transaction the
          // facts do, so a committed import always has the workbook it
          // was read from
          yield* storage
            .bind({ tenantId, attachmentId: input.attachmentId, ownerUserId: as.userId })
            .pipe(Effect.catch(() => Effect.fail(new AttachmentUnavailable())))

          const importId = yield* insertImport({
            tenantId,
            batchId,
            itemId: ready.item.id,
            itemRevisionId: ready.revision.id,
            sourceAttachmentId: input.attachmentId,
            filenameSnapshot: meta.filename,
            sizeBytes: meta.size.toString(),
            // what the store itself verified the bytes to be, never a
            // value a browser sent: this is what later tells the original
            // from a substitute
            contentHashAlgorithm: meta.integrityAlgorithm,
            contentHash: meta.integrityValue,
            actorId: as.userId,
            defaultBasis: input.defaultBasis?.trim() || null,
            importedCount: written.length,
          })
          yield* insertImportRows(tenantId, importId, written)

          // One wake-up for the whole import, not two thousand. The
          // unread marks are already on each owner's row - those are
          // durable state and were written per entry - so what is left
          // to say is only "this round changed", once.
          yield* announce(tenantId, batchId, [
            { kind: 'entries-changed' },
            { kind: 'result-changed' },
          ])
          return { importId, importedCount: written.length }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
    if (done.importedCount >= STATISTICS_REFRESH_AT) {
      yield* withDb(refreshEntryStatistics).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning('could not refresh the entry statistics after an import', cause),
        ),
      )
    }
    return done
  })

  const reverseAdministrativeImport: CommitMethods['reverseAdministrativeImport'] = Effect.fn(
    'Assessment.reverseAdministrativeImport',
  )(function* (tenantId, importId, input, as) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const located = yield* importOf(tenantId, importId)
          if (located === null) return yield* new AdministrativeImportNotFound()
          const locked = yield* lockBatch(tenantId, located.batchId, as)
          if (!locked) return yield* new AdministrativeImportNotFound()
          // read again under the lock: the authority to record in this
          // round, held now by whoever is pressing - not by whoever made
          // the import
          yield* visibleImport(tenantId, importId, as)
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          const reason = input.reason.trim()
          if (reason === '') {
            return yield* new EntryActionRefused({ action: 'abandon', reason: 'reason-required' })
          }

          const linked = yield* reversalCandidatesOf(tenantId, importId, {
            batchId: located.batchId,
            userId: as.userId,
          })
          const candidates = linked.filter((one) => one.status !== 'voided')
          // withdrawn one by one already, or withdrawn whole before: there
          // is nothing left for a reversal to say, and saying nothing is
          // not an event
          if (candidates.length === 0) return { affectedCount: 0 }

          // Every rule the single withdrawal asks, asked of every row
          // before any row moves: this person's reach over the person the
          // fact is about, the phase, and the fact being one an office
          // recorded. Any refusal is the whole file's.
          const gate = yield* deps
            .recordGate(as, located.batchId, located.itemId)
            .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
          const refusals = candidates.flatMap((one) => {
            const refused = (reason: string) => [
              { rowNo: one.rowNo, field: null, severity: 'error' as const, reason },
            ]
            if (one.source !== 'record' && one.source !== 'import') {
              return refused('entry-not-abandonable')
            }
            if (!one.reached) return refused('participant-out-of-scope')
            if (one.participantUserId === as.userId) return refused('self-record-refused')
            const decision = gate(one.participantId)
            return decision.allowed ? [] : refused(decision.reason)
          })
          if (refusals.length > 0) return yield* refusalOf(refusals)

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
              return yield* refusalOf([
                {
                  rowNo: one.rowNo,
                  field: null,
                  severity: 'error',
                  reason: 'entry-not-abandonable',
                },
              ])
            }
            cancelledReview = cancelledReview || withdrawn.cancelledReview
          }
          // why these went together: each entry's own event already says
          // it was withdrawn, and this is the one line that says it was
          // this import being taken back
          yield* insertImportEvent({
            tenantId,
            importId,
            kind: 'reversed',
            actorId: as.userId,
            reason,
            affectedCount: candidates.length,
          })
          yield* announce(tenantId, located.batchId, [
            { kind: 'entries-changed' },
            { kind: 'result-changed' },
            // the queues too, when an appeal just left them
            ...(cancelledReview
              ? ([{ kind: 'review-inbox-changed' }, { kind: 'review-instance-changed' }] as const)
              : []),
          ])
          return { affectedCount: candidates.length }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
  })

  return {
    previewAdministrativeImport,

    commitAdministrativeImport,

    reverseAdministrativeImport,
  }
}
