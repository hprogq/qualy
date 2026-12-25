import { Effect, Result } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { readWorkbook } from '@qualy/spreadsheet'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { oneBatch } from '../batch/db.ts'
import {
  AdministrativeImportBusy,
  AdministrativeImportInvalid,
  AttachmentUnavailable,
  BatchNotFound,
  BatchReadOnly,
  EntryActionRefused,
  ItemNotFound,
  ItemRevisionConflict,
} from '../errors.ts'
import { type BatchContext, type ItemTypeDriver, ScoringRuntimeCatalog } from '../plugin.ts'
import {
  boundEvidenceKeys,
  fillBoundEvidence,
  followedBindings,
} from '../scoring/bound-evidence.ts'
import { proveSettlements } from '../scoring/failure-boundary.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import {
  canonicalRecognition,
  judgeRecognition,
  recognitionFormFields,
} from '../scoring/recognition.ts'
import { dieQuery } from '../server/context.ts'
import { provenColumns } from './columns.ts'
import { effectiveEntryCounts, importOfAttachment, resolveImportParticipants } from './db.ts'
import type { AdministrativeImportDeps } from './deps.ts'
import { filledRows, judgeRows, markDuplicateFacts, summarise } from './preview.ts'
import type { ImportQuestion } from './question.ts'
import type { ImportReach } from './reach.ts'
import { readSourceBytes, SourceUnreadable } from './read-source.ts'
import type { AdministrativeImportPreview, ImportIssue } from './views.ts'
import { parseAdministrativeWorkbook, WorkbookUnreadable } from './workbook.ts'

// Every row of a file held against the question, the round and its people.

/**
 * The columns a workbook offers for a question's own fields.
 *
 * Asked of the question's driver, which is the only thing that knows what
 * its fields are: a key the payload keeps the answer under, and the schema
 * the answer is judged by - a choice with its words, a decimal with its
 * scale, a date held to the round. A field no cell can carry, such as a
 * file, is simply not offered.
 */
export const evidenceFieldsOf = (
  driver: ItemTypeDriver,
  formConfig: unknown,
  batch: BatchContext,
  plan: ScoringPlan,
) =>
  (driver.bindableFields?.(formConfig, batch) ?? [])
    // a field the determination stands for is the determination's column,
    // not a second column that could only agree with it or contradict it
    .filter((one) => !boundEvidenceKeys(plan).has(one.payloadKey))
    .map((one) => ({
      key: one.payloadKey,
      schema: one.schema,
      always: one.always,
    }))

/** what the office determines in a column of its own: all of it but what follows from another column */
export const determinedFieldsOf = (plan: ScoringPlan) => {
  const follows = new Set(followedBindings(plan).map(({ recognitionId }) => recognitionId))
  return (recognitionFormFields(plan) ?? []).filter(({ id }) => !follows.has(id))
}

/** whether the question insists on material a workbook cannot carry */
export const requiresAttachment = (formConfig: unknown): boolean => {
  const fields = (formConfig as { fields?: unknown } | null)?.fields
  if (!Array.isArray(fields)) return false
  return fields.some((raw) => {
    const field = raw as { type?: unknown; required?: unknown }
    return field.type === 'attachment' && field.required === true
  })
}

export const refusalOf = (issues: readonly (ImportIssue & { rowNo: number | null })[]) =>
  new AdministrativeImportInvalid({
    issues: issues.map((one) => ({
      rowNo: one.rowNo,
      field: one.field,
      severity: one.severity,
      reason: one.reason,
    })),
  })

/** a file with nobody in it, or nothing said of anybody who is */
const nothingIn = () =>
  new AdministrativeImportInvalid({
    issues: [{ rowNo: null, field: null, severity: 'error', reason: 'no-rows' }],
  })

export const makeImportJudging = (
  deps: AdministrativeImportDeps,
  { administrativeQuestion }: ImportQuestion,
  { reachableImport }: ImportReach,
) => {
  const { withDb, storage } = deps

  /**
   * The part of an import a preview stops after and a commit carries on
   * from.
   *
   * Reading the file, judging every row and proving the arithmetic all
   * happen here, outside any transaction. That is the whole reason a commit
   * can afford to hold the batch lock: by the time it takes one, the only
   * work left is writing and one more look at what could have moved.
   */
  const previewOf = Effect.fn('Assessment.administrativeImportPreview')(function* (
    tenantId: string,
    batchId: string,
    input: {
      attachmentId: string
      itemId: string
      expectedItemRevisionId: string
      defaultBasis?: string
    },
    as: Principal,
    runtime: ScoringRuntimeCatalog['Service'],
  ) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (!batch) return yield* new BatchNotFound()
    if (batch.status === 'archived') return yield* new BatchReadOnly()
    const ready = yield* administrativeQuestion(tenantId, input.itemId, as)
    if (ready.item.batchId !== batchId) return yield* new ItemNotFound()
    // the question the file was filled in against, before its contents
    // are read: a newly required field must say "the paper moved", not
    // "this cell is missing"
    if (ready.revision.id !== input.expectedItemRevisionId) {
      return yield* new ItemRevisionConflict({
        itemId: ready.item.id,
        currentRevisionId: ready.item.currentRevisionId,
      })
    }
    // no import can carry a file it cannot attach material for
    if (requiresAttachment(ready.revision.formConfig)) {
      return yield* new EntryActionRefused({ action: 'import', reason: 'attachment-required' })
    }

    // the bytes, read back from the store rather than taken from anybody,
    // and read as a workbook under the process's one permit
    const source = storage
      .read({ tenantId, attachmentId: input.attachmentId }, (meta) =>
        Effect.gen(function* () {
          if (meta.ownerUserId !== as.userId) return yield* new AttachmentUnavailable()
          if (meta.status === 'staged') return
          // Once a workbook is history, its original whole-import boundary
          // applies to previews too; ownership no longer bypasses that boundary.
          const existing = yield* dieQuery(
            withDb(importOfAttachment({ tenantId, attachmentId: meta.id })),
          )
          if (existing === null || existing.batchId !== batchId || existing.itemId !== input.itemId)
            return yield* new AttachmentUnavailable()
          yield* reachableImport(tenantId, existing.importId, as).pipe(
            Effect.catchTag(
              'ASSESSMENT_ADMINISTRATIVE_IMPORT_NOT_FOUND',
              () => new AttachmentUnavailable(),
            ),
          )
        }),
      )
      .pipe(
        Effect.catchTags({
          STORAGE_ATTACHMENT_NOT_FOUND: () => new AttachmentUnavailable(),
          STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
        }),
        Effect.flatMap((opened) =>
          readSourceBytes(opened).pipe(
            Effect.catch((error: SourceUnreadable) =>
              Effect.fail(
                new AdministrativeImportInvalid({
                  issues: [{ rowNo: null, field: null, severity: 'error', reason: error.reason }],
                }),
              ),
            ),
          ),
        ),
        Effect.scoped,
      )
    const parsed = yield* readWorkbook({
      bytes: source,
      read: parseAdministrativeWorkbook,
      busy: () => new AdministrativeImportBusy(),
      refused: (error) =>
        new AdministrativeImportInvalid({
          issues: [
            {
              rowNo: error instanceof WorkbookUnreadable ? error.rowNo : null,
              field: error instanceof WorkbookUnreadable ? error.column : null,
              severity: 'error',
              reason: error instanceof WorkbookUnreadable ? error.reason : 'not-xlsx',
            },
          ],
        }),
    })
    // A template with nothing filled in is not an import of nothing, it is a
    // file the reader has not finished. Judged here rather than in the
    // parser, which reads a workbook without knowing what it is for - the
    // template this very endpoint hands out has no rows either.
    if (parsed.rows.length === 0) return yield* nothingIn()
    // The metadata is not a credential, but it does say which question the
    // file believes it answers, and disagreement is the reader's mistake
    // rather than something to reconcile.
    //
    // Two different mistakes, and they are told apart because the way out
    // differs: a file built for another question was never this question's
    // to import, while a file built for this one whose form has since moved
    // is answering a version that no longer exists. Calling the first of
    // those "the form changed" sends somebody looking for a change nobody
    // made.
    if (parsed.metadata.batchId !== batchId || parsed.metadata.itemId !== ready.item.id) {
      return yield* new AdministrativeImportInvalid({
        issues: [
          { rowNo: null, field: null, severity: 'error', reason: 'template-for-another-item' },
        ],
      })
    }
    if (parsed.metadata.itemRevisionId !== ready.revision.id) {
      return yield* new ItemRevisionConflict({
        itemId: ready.item.id,
        currentRevisionId: ready.item.currentRevisionId,
      })
    }

    const numbers = [
      ...new Set(parsed.rows.map((row) => row.businessNo).filter((one) => one !== '')),
    ]
    const found = yield* dieQuery(
      withDb(
        resolveImportParticipants({
          tenantId,
          batchId,
          actorId: as.userId,
          businessNos: numbers,
        }),
      ),
    )
    const reachable = new Map(
      found.map((one) => [
        one.businessNo,
        { id: one.participantId, displayName: one.displayName, businessNo: one.businessNo },
      ]),
    )
    const held = yield* dieQuery(
      withDb(
        effectiveEntryCounts({
          tenantId,
          itemId: ready.item.id,
          participantIds: found.map((one) => one.participantId),
        }),
      ),
    )

    const recognitionFields = determinedFieldsOf(ready.plan)
    const evidenceFields = evidenceFieldsOf(
      ready.driver,
      ready.revision.formConfig,
      ready.context,
      ready.plan,
    )
    // What each column MEANS, decided from the frozen revision rather than
    // read out of the file. The workbook may say where a field was put; a
    // hidden sheet saying what a word stands for is a hidden sheet rewriting
    // the reading the person saw.
    const layout = provenColumns(parsed, {
      locale: parsed.metadata.locale,
      evidence: evidenceFields,
      recognition: recognitionFields.map((field) => ({ id: field.id, schema: field.schema })),
    })
    if ('refusals' in layout) {
      return yield* new AdministrativeImportInvalid({
        issues: layout.refusals.map((refusal) => ({
          rowNo: null,
          field: refusal.field,
          severity: 'error' as const,
          reason: refusal.reason,
        })),
      })
    }
    // the columns are the question's now, so a cell outside them is content
    // the import would keep without reading
    if (parsed.unread !== null) {
      return yield* new AdministrativeImportInvalid({
        issues: [
          {
            rowNo: parsed.unread.rowNo,
            field: parsed.unread.column,
            severity: 'error',
            reason: 'extra-column',
          },
        ],
      })
    }
    const followed = followedBindings(ready.plan)
    const filled = filledRows(
      parsed.rows,
      recognitionFields.length > 0 ||
        followed.length > 0 ||
        evidenceFields.some(({ always }) => always),
    )
    if (filled.length === 0) return yield* nothingIn()
    const rows = judgeRows({
      parsed: { ...parsed, rows: filled },
      columns: layout.columns,
      defaultBasis: input.defaultBasis ?? '',
      reachable,
      evidenceSchemas: new Map(evidenceFields.map((one) => [one.key, one.schema])),
      recognitionSchemas: new Map(recognitionFields.map((one) => [one.id, one.schema as never])),
      requiredRecognitionIds: recognitionFields.map((one) => one.id),
      followed,
      held,
      maxEntries: ready.item.maxEntries,
      actorUserId: as.userId,
      participantUserIds: new Map(found.map((one) => [one.participantId, one.userId])),
    })

    // the phase, asked of each person by name: a supplementary phase that
    // admits some people refuses the others row by row, the way the single
    // record would refuse each of them
    const gate = yield* deps
      .recordGate(as, batchId, ready.item.id)
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
    const admitted = rows.map((row) => {
      if (row.matchedParticipant === null) return row
      const decision = gate(row.matchedParticipant.id)
      if (decision.allowed) return row
      return {
        ...row,
        issues: [
          ...row.issues,
          { severity: 'error' as const, field: 'businessNo', reason: decision.reason },
        ],
      }
    })

    // The material held to the question's own form, by the same decoder the
    // single record passes through: required answers, dates inside the
    // round, a decimal's scale. What it hands back is the canonical payload,
    // and that - not the cell text - is what gets written.
    const decoded = yield* Effect.forEach(admitted, (row) =>
      row.issues.some((one) => one.severity === 'error')
        ? Effect.succeed(row)
        : Effect.result(
            ready.driver.decodePayload(
              ready.revision.formConfig,
              // the columns the file did not have: what the office
              // determined is what the filing side of a bound field says
              fillBoundEvidence(ready.plan, row.payload, row.recognition),
              ready.context,
            ),
          ).pipe(
            Effect.map((result) =>
              Result.isSuccess(result)
                ? { ...row, payload: result.success as Record<string, unknown> }
                : {
                    ...row,
                    issues: [
                      ...row.issues,
                      ...result.failure.issues.map((issue) => ({
                        severity: 'error' as const,
                        field: `evidence.${issue.field}`,
                        reason: issue.reason,
                      })),
                    ],
                  },
            ),
          ),
    )

    // The determination held to the question's own contract, the one way the
    // single record is: judged by the same judge, then stored the one way it
    // means. A spreadsheet does not get a second validator - "3.0" and "3.00"
    // written by two doors would make every later comparison a fact about who
    // typed it. And a question that asks nothing still gets a determination,
    // `{}`, because the table refuses an approved fact without one.
    const settled = decoded.map((row) => {
      if (row.issues.some((one) => one.severity === 'error')) return row
      const wrong = judgeRecognition(
        ready.plan.recognitionSchemas,
        row.recognition,
        ready.context.materialRange,
      )
      if (wrong.length > 0) {
        return {
          ...row,
          issues: [
            ...row.issues,
            ...wrong.map((issue) => ({
              severity: 'error' as const,
              field:
                issue.recognitionId === '' ? 'recognition' : `recognition.${issue.recognitionId}`,
              reason: issue.reason,
            })),
          ],
        }
      }
      const canonical = canonicalRecognition(ready.plan.recognitionSchemas, row.recognition)
      return { ...row, recognition: canonical, recognitionHash: hashCanonicalJson(canonical) }
    })

    // here rather than in the row reader, because only now are two rows
    // comparable: the payload has been through the question's own decoder
    // and the determination through its canonicaliser
    const marked = markDuplicateFacts(settled)

    // the arithmetic, proven for every distinct determination before any
    // of it could be written - never inside a transaction, never once
    // per row. What is proven is exactly what will be written.
    const provable = marked
      .filter((row) => !row.issues.some((one) => one.severity === 'error'))
      .map((row) => row.recognition)
    const proven = yield* proveSettlements(
      runtime,
      {
        tenantId,
        batchId,
        itemId: ready.item.id,
        revisionId: ready.revision.id,
        plan: ready.plan,
      },
      provable,
    )
    const judged = marked.map((row) => {
      const answer = proven.get(row.recognitionHash)
      if (answer === undefined || 'identity' in answer) return row
      return {
        ...row,
        issues: [
          ...row.issues,
          {
            severity: 'error' as const,
            field: 'recognition',
            reason: 'determination-refused',
            detail: answer.refused.reason,
          },
        ],
      }
    })

    const summary = { ...summarise(judged), blank: parsed.rows.length - filled.length }
    return {
      item: { id: ready.item.id, title: ready.item.title, revisionId: ready.revision.id },
      summary,
      rows: judged.map((row) => ({
        rowNo: row.rowNo,
        businessNo: row.matchedParticipant === null ? '' : row.businessNo,
        displayNameFromFile: row.matchedParticipant === null ? '' : row.displayNameFromFile,
        matchedParticipant: row.matchedParticipant,
        payloadPreview: row.matchedParticipant === null ? {} : row.payload,
        recognitionPreview: row.matchedParticipant === null ? {} : row.recognition,
        basis: row.matchedParticipant === null ? '' : row.basis,
        issues: (row.matchedParticipant === null
          ? row.issues.map(({ severity, field, reason }) => ({ severity, field, reason }))
          : row.issues) as readonly ImportIssue[],
      })),
      canCommit: summary.errors === 0 && summary.rows > 0,
    } satisfies AdministrativeImportPreview
  })

  return {
    previewOf,
  }
}

export type ImportJudging = ReturnType<typeof makeImportJudging>
