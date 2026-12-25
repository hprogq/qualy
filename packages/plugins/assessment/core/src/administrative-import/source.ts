import { Clock, Effect } from 'effect'
import type { AttachmentOpen } from '@qualy/plugin-storage/server'
import type { UploadTicket } from '@qualy/plugin-storage/upload'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { AttachmentMetaView } from '../attachment/service.ts'
import { RECORD_ROSTER_CODES } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import {
  AdministrativeImportInvalid,
  AdministrativeImportNotFound,
  AttachmentUnavailable,
  BatchNotFound,
  BatchReadOnly,
  EntryActionRefused,
  ItemNotFound,
} from '../errors.ts'
import { officePeoplePage } from '../office/people-db.ts'
import { dieQuery } from '../server/context.ts'
import { followedBindings } from '../scoring/bound-evidence.ts'
import type { AdministrativeImportDeps } from './deps.ts'
import { determinedFieldsOf, evidenceFieldsOf, requiresAttachment } from './judging.ts'
import type { ImportQuestion } from './question.ts'
import type { ImportReach } from './reach.ts'
import {
  ADMIN_IMPORT_LIMITS,
  BASIS_HEADER,
  buildAdministrativeWorkbook,
  NAME_HEADER,
  type TemplateColumn,
  templateLayout,
} from './workbook.ts'

// The workbook: the empty one to fill in, the filled one coming back, and
// opening it again later.

/** a column of the template: whose row it is, one of the question's fields, or why */
export interface ImportColumn {
  readonly kind: 'number' | 'name' | 'evidence' | 'recognition' | 'basis'
  /** the field it is, by the key a row's values are told under; empty for the others */
  readonly key: string
  readonly name: string
  readonly must: boolean
  readonly type: TemplateColumn['type'] | null
  readonly choices: readonly { readonly label: string; readonly value: string }[]
}

export interface ImportColumns {
  readonly columns: readonly ImportColumn[]
  /** as many rows as one file may have */
  readonly mostRows: number
  /** a list cannot carry what the question insists on */
  readonly refused: 'attachment-required' | null
}

export interface SourceMethods {
  /**
   * The workbook for one question as it stands, built rather than stored.
   *
   * Admission is the same one the recording itself asks for: a live
   * administrative question in a round this caller may record on. A
   * template is a projection of the current version and carries which
   * version that was, which is what lets the import refuse a file filled
   * in against a question that has since moved.
   */
  readonly administrativeImportTemplate: (
    tenantId: string,
    itemId: string,
    locale: string,
    as: Principal,
    /** whose rows stand in it already: nobody's, whoever has nothing recorded yet, or everybody's */
    people?: 'none' | 'open' | 'all',
  ) => Effect.Effect<
    { bytes: Uint8Array; filename: string },
    ItemNotFound | EntryActionRefused | AccessDenied
  >
  /** what the template asks for, column by column, and why there is none where there is not */
  readonly administrativeImportColumns: (
    tenantId: string,
    itemId: string,
    locale: string,
    as: Principal,
  ) => Effect.Effect<ImportColumns, ItemNotFound | EntryActionRefused | AccessDenied>
  /** a door for the workbook itself, which is not evidence backing a claim */
  readonly prepareAdministrativeImportUpload: (
    tenantId: string,
    batchId: string,
    input: {
      itemId: string
      filename: string
      declaredMime: string
      size: string
    },
    as: Principal,
  ) => Effect.Effect<
    UploadTicket,
    | BatchNotFound
    | ItemNotFound
    | BatchReadOnly
    | EntryActionRefused
    | AdministrativeImportInvalid
    | AccessDenied
  >
  readonly completeAdministrativeImportUpload: (
    tenantId: string,
    reservationId: string,
    as: Principal,
  ) => Effect.Effect<
    { id: string; filename: string; declaredMime: string; size: string; status: string },
    AttachmentUnavailable | EntryActionRefused
  >
  /**
   * The original workbook, opened.
   *
   * A class list is personal data a spreadsheet at a time, so the door is
   * stricter than the import's own: the reader must reach every person in
   * it, today. Knowing the import happened is the round's history; reading
   * the names is not, for somebody whose reach covers only part of the round.
   */
  readonly openAdministrativeImportSource: (
    tenantId: string,
    importId: string,
    as: Principal,
  ) => Effect.Effect<
    AttachmentOpen,
    AdministrativeImportNotFound | AccessDenied | AttachmentUnavailable
  >
  /** Resolve the source only after the same whole-import reach check as opening it. */
  readonly administrativeImportSourceId: (
    tenantId: string,
    importId: string,
    as: Principal,
  ) => Effect.Effect<string, AdministrativeImportNotFound | AccessDenied>
  readonly describeAdministrativeImportSource: (
    tenantId: string,
    importId: string,
    as: Principal,
  ) => Effect.Effect<
    AttachmentMetaView,
    AdministrativeImportNotFound | AccessDenied | AttachmentUnavailable
  >
}

export const makeSourceMethods = (
  deps: AdministrativeImportDeps,
  { administrativeQuestion }: ImportQuestion,
  { reachableImport }: ImportReach,
): SourceMethods => {
  const { withDb, storage } = deps

  const administrativeImportColumns: SourceMethods['administrativeImportColumns'] = Effect.fn(
    'Assessment.administrativeImportColumns',
  )(function* (tenantId, itemId, locale, as) {
    const { driver, revision, context, plan } = yield* administrativeQuestion(tenantId, itemId, as)
    const evidence = evidenceFieldsOf(driver, revision.formConfig, context, plan)
    // a determination worked out of a field cannot do without that field
    const wanted = new Set([
      ...evidence.flatMap(({ key, always }) => (always ? [key] : [])),
      ...followedBindings(plan).map(({ payloadKey }) => payloadKey),
    ])
    const { columns } = templateLayout({
      locale,
      evidence,
      recognition: determinedFieldsOf(plan).map(({ id, schema }) => ({ id, schema })),
    })
    const plain = (kind: 'number' | 'name' | 'basis', name: string, must: boolean) => ({
      kind,
      key: '',
      name,
      must,
      type: null,
      choices: [],
    })
    return {
      columns: [
        plain('number', yield* deps.businessNoLabel(tenantId, locale), true),
        plain('name', NAME_HEADER, false),
        ...columns.map(({ kind, key, header, type, choices }) => ({
          kind,
          key,
          name: header,
          must: kind === 'recognition' || wanted.has(key),
          type,
          choices: choices ?? [],
        })),
        plain('basis', BASIS_HEADER, false),
      ],
      mostRows: ADMIN_IMPORT_LIMITS.maxRows,
      refused: requiresAttachment(revision.formConfig) ? 'attachment-required' : null,
    }
  })

  const administrativeImportTemplate: SourceMethods['administrativeImportTemplate'] = Effect.fn(
    'Assessment.administrativeImportTemplate',
  )(function* (tenantId, itemId, locale, as, people = 'none') {
    const ready = yield* administrativeQuestion(tenantId, itemId, as)
    const named =
      people === 'none'
        ? []
        : (yield* dieQuery(
            withDb(
              officePeoplePage(
                {
                  tenantId,
                  batchId: ready.item.batchId,
                  reach: { userId: as.userId, permissionCode: RECORD_ROSTER_CODES },
                },
                ready.item.id,
                { open: people === 'open' },
                { page: 1, limit: ADMIN_IMPORT_LIMITS.maxRows + 1 },
              ),
            ),
          )).items
    // a file nobody could bring back whole is not handed out
    if (named.length > ADMIN_IMPORT_LIMITS.maxRows)
      return yield* new EntryActionRefused({ action: 'import', reason: 'too-many-rows' })
    const fields = determinedFieldsOf(ready.plan)
    const businessNoLabel = yield* deps.businessNoLabel(tenantId, locale)
    const bytes = yield* Effect.promise(() =>
      buildAdministrativeWorkbook({
        batchId: ready.item.batchId,
        itemId: ready.item.id,
        itemRevisionId: ready.revision.id,
        itemTitle: ready.item.title,
        locale,
        businessNoLabel,
        evidence: evidenceFieldsOf(
          ready.driver,
          ready.revision.formConfig,
          ready.context,
          ready.plan,
        ),
        recognition: fields.map((field) => ({ id: field.id, schema: field.schema })),
        // whoever has no number cannot be found by one, and is recorded by hand
        people: named.flatMap(({ businessNo, name }) =>
          businessNo === null ? [] : [{ businessNo, name }],
        ),
      }),
    )
    // Named after the question, what it is and when it was taken. A
    // folder of these is otherwise a folder of questions, and a template
    // goes stale the moment the question's form moves - the stamp is how
    // somebody tells this morning's download from last week's. Read in
    // the round's own clock, which is the one its dates are written in.
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, ready.item.batchId)))
    const stamp = new Intl.DateTimeFormat('en-CA', {
      timeZone: batch?.timezone ?? 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(new Date(yield* Clock.currentTimeMillis))
      .replace(/[^0-9]/g, '')
    return { bytes, filename: `${ready.item.title}_导入模板_${stamp}.xlsx` }
  })

  const prepareAdministrativeImportUpload: SourceMethods['prepareAdministrativeImportUpload'] =
    Effect.fn('Assessment.prepareAdministrativeImportUpload')(
      function* (tenantId, batchId, input, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        if (batch.status === 'archived') return yield* new BatchReadOnly()
        const ready = yield* administrativeQuestion(tenantId, input.itemId, as)
        if (ready.item.batchId !== batchId) return yield* new ItemNotFound()
        return yield* storage
          .prepareUpload({
            tenantId,
            ownerUserId: as.userId,
            filename: input.filename,
            declaredMime: input.declaredMime,
            size: BigInt(input.size),
            // no bigger than the reader will open: a larger file would be
            // stored, counted against the uploader's quota, and refused on
            // every preview
            maxFileBytes: BigInt(ADMIN_IMPORT_LIMITS.maxFileBytes),
          })
          .pipe(
            Effect.catchTags({
              STORAGE_UPLOAD_REFUSED: (refused) =>
                refused.reason === 'file-too-large'
                  ? new AdministrativeImportInvalid({
                      issues: [
                        { rowNo: null, field: null, severity: 'error', reason: 'file-too-large' },
                      ],
                    })
                  : new EntryActionRefused({ action: 'import', reason: refused.reason }),
              STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
            }),
          )
      },
    )

  const completeAdministrativeImportUpload: SourceMethods['completeAdministrativeImportUpload'] =
    Effect.fn('Assessment.completeAdministrativeImportUpload')(
      function* (tenantId, reservationId, as) {
        return yield* storage
          .completeUpload({ tenantId, ownerUserId: as.userId, reservationId })
          .pipe(
            Effect.map((meta) => ({
              id: meta.id,
              filename: meta.filename,
              declaredMime: meta.declaredMime,
              size: meta.size.toString(),
              status: meta.status,
            })),
            Effect.catchTags({
              STORAGE_RESERVATION_NOT_FOUND: () => new AttachmentUnavailable(),
              STORAGE_RESERVATION_INVALID: (refused) =>
                new EntryActionRefused({ action: 'import', reason: refused.reason }),
              STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
            }),
          )
      },
    )

  const openAdministrativeImportSource: SourceMethods['openAdministrativeImportSource'] = Effect.fn(
    'Assessment.openAdministrativeImportSource',
  )(function* (tenantId, importId, as) {
    const found = yield* reachableImport(tenantId, importId, as)
    // the import has already answered who may read it; the store is only
    // asked whether the bytes are still there
    return yield* storage
      .open({ tenantId, attachmentId: found.sourceAttachmentId }, () => Effect.void)
      .pipe(
        Effect.catchTags({
          STORAGE_ATTACHMENT_NOT_FOUND: () => new AttachmentUnavailable(),
          STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
        }),
      )
  })

  const administrativeImportSourceId: SourceMethods['administrativeImportSourceId'] = Effect.fn(
    'Assessment.administrativeImportSourceId',
  )(function* (tenantId, importId, as) {
    const found = yield* reachableImport(tenantId, importId, as)
    return found.sourceAttachmentId
  })

  const describeAdministrativeImportSource: SourceMethods['describeAdministrativeImportSource'] =
    Effect.fn('Assessment.describeAdministrativeImportSource')(function* (tenantId, importId, as) {
      const attachmentId = yield* administrativeImportSourceId(tenantId, importId, as)
      const meta = yield* storage
        .metadata({ tenantId, attachmentId })
        .pipe(Effect.catchTag('STORAGE_ATTACHMENT_NOT_FOUND', () => new AttachmentUnavailable()))
      return {
        id: meta.id,
        filename: meta.filename,
        declaredMime: meta.declaredMime,
        size: meta.size.toString(),
        status: meta.status,
      }
    })

  return {
    administrativeImportColumns,
    administrativeImportTemplate,

    prepareAdministrativeImportUpload,

    completeAdministrativeImportUpload,

    openAdministrativeImportSource,

    administrativeImportSourceId,

    describeAdministrativeImportSource,
  }
}
