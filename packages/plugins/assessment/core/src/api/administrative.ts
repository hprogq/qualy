import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  MAX_CURSOR_LENGTH,
  numberedPageOf,
  numberedPageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { contentDescriptor } from '@qualy/plugin-storage/content'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AdministrativeImportBusy,
  AdministrativeImportInvalid,
  AdministrativeImportNotFound,
  AdministrativeRecordFilesNotShareable,
  AdministrativeRecordNotFound,
  AdministrativeRecordRefused,
  AdministrativeRecordTargetsChanged,
  AttachmentUnavailable,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { configJson, idList, personRef } from './shared.ts'

// What staff record themselves: one determination for several people, and a
// file of them.

/**
 * How a bulk administrative act found its people.
 *
 * Kept as history once the act is written and never resolved again: it says
 * the selection that was made, not who the act applies to (§32.78).
 */
const recordTargetInput = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('people'), participantIds: idList }),
  Schema.Struct({
    kind: Schema.Literal('organization'),
    orgNodeIds: idList,
    userTypeIds: idList,
  }),
])

const recordBlockerView = Schema.Struct({
  participantId: Schema.String,
  userId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  reason: Schema.String,
})

const recordOperationView = Schema.Struct({
  id: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  targetKind: Schema.String,
  recordedCount: Schema.Number,
  voidedCount: Schema.Number,
  actorName: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
})

/** the standings an administrative fact can currently be in */
const administrativeStatus = Schema.Literals([
  'draft',
  'in_review',
  'needs_revision',
  'approved',
  'rejected',
  'voided',
])

/** what is wrong with one row, or with the file as a whole */
const importIssue = Schema.Struct({
  severity: Schema.Literals(['error', 'warning']),
  /** the field it is about, when it is about one */
  field: Schema.NullOr(Schema.String),
  reason: Schema.String,
  /** a calculator's own words, when the refusal is its */
  detail: Schema.optional(Schema.String),
})

/**
 * One row of the workbook as the server reads it.
 *
 * `matchedParticipant` is null for every refusal a business number can earn
 * - unknown, excluded, out of the caller's reach - deliberately: telling
 * them apart would make the import door a directory of other people's
 * students, readable a spreadsheet at a time.
 */
const importPreviewRow = Schema.Struct({
  rowNo: Schema.Number,
  businessNo: Schema.String,
  /** what the file calls them, for the reader to check against the match */
  displayNameFromFile: Schema.String,
  matchedParticipant: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      displayName: Schema.String,
      businessNo: Schema.NullOr(Schema.String),
    }),
  ),
  payloadPreview: configJson,
  recognitionPreview: configJson,
  basis: Schema.String,
  issues: Schema.Array(importIssue),
})

/** one row of the administrative record book */
const administrativeEntryView = Schema.Struct({
  entryId: Schema.String,
  participant: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    displayName: Schema.String,
    businessNo: Schema.NullOr(Schema.String),
  }),
  item: Schema.Struct({ id: Schema.String, title: Schema.String }),
  source: Schema.Literals(['record', 'import']),
  status: administrativeStatus,
  revision: Schema.Struct({
    id: Schema.String,
    payload: configJson,
    /** the basis, which an administrative fact is never written without */
    note: Schema.NullOr(Schema.String),
    actorId: Schema.String,
    actorName: Schema.NullOr(Schema.String),
    createdAt: Schema.String,
  }),
  recognition: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      /** the question version this determination was judged under */
      itemRevisionId: Schema.String,
      values: configJson,
      /** that version's own fields, in the order it declares them */
      fields: Schema.Array(Schema.Struct({ id: Schema.String, schema: configJson })),
      /**
       * Who settled it and when, which is not who filed the fact.
       *
       * They are the same hand for a record written in one act, and they
       * part the moment an appeal re-determines one: the record stays as
       * the office wrote it while somebody else decides what it is
       * recognised as. Read off the determination's own row, because a
       * screen borrowing the filing's author says the office decided
       * something it did not.
       */
      source: Schema.Literals(['review', 'record', 'import', 'system', 'redetermination']),
      actorName: Schema.NullOr(Schema.String),
      createdAt: Schema.String,
    }),
  ),
  /** the bulk act it arrived in, when it arrived in one */
  importId: Schema.NullOr(Schema.String),
  operationId: Schema.NullOr(Schema.String),
})

const importStanding = Schema.Struct({
  approved: Schema.Number,
  inReview: Schema.Number,
  rejected: Schema.Number,
  voided: Schema.Number,
  /** anything else, so the parts always add up to what was imported */
  other: Schema.Number,
})

/**
 * One import, as the history lists it.
 *
 * What it currently comes to is counted from its entries whenever somebody
 * asks rather than stored on the import: the entries already know, and a
 * second copy is a copy that can disagree with them.
 */
/**
 * The original file's identity, behind the same reach its contents are.
 *
 * A workbook's name carries what the workbook does - 软件2301张三李四处分名单.xlsx
 * names people as plainly as the rows inside it - so it belongs with the rows
 * rather than with the fact that an import happened. A shape rather than a
 * nullable string, so a screen written later cannot print it without first
 * asking whether it is there.
 */
const administrativeImportSource = Schema.Union([
  Schema.Struct({ available: Schema.Literal(false) }),
  Schema.Struct({
    available: Schema.Literal(true),
    /** the workbook's name as it was uploaded */
    filename: Schema.String,
    /** decimal bytes */
    size: Schema.String,
    /** what the store verified the original to be when it was imported */
    integrity: Schema.NullOr(Schema.Struct({ algorithm: Schema.String, value: Schema.String })),
  }),
])

const administrativeImportView = Schema.Struct({
  id: Schema.String,
  item: Schema.Struct({ id: Schema.String, title: Schema.String }),
  source: administrativeImportSource,
  actor: Schema.NullOr(personRef),
  createdAt: Schema.String,
  importedCount: Schema.Number,
  standing: importStanding,
})

/** one import, whole: what it was, what it did, and what it comes to now */
const administrativeImportDetail = Schema.Struct({
  id: Schema.String,
  batchId: Schema.String,
  item: Schema.Struct({ id: Schema.String, title: Schema.String }),
  /** the question version every row of it answered */
  itemRevision: Schema.Struct({ id: Schema.String, revisionNo: Schema.Number }),
  source: administrativeImportSource,
  actor: Schema.NullOr(personRef),
  createdAt: Schema.String,
  defaultBasis: Schema.NullOr(Schema.String),
  importedCount: Schema.Number,
  standing: importStanding,
  reversals: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      actor: Schema.NullOr(personRef),
      reason: Schema.NullOr(Schema.String),
      /** how many were still in effect and were withdrawn by it */
      affectedCount: Schema.Number,
      createdAt: Schema.String,
    }),
  ),
  capabilities: Schema.Struct({ reverse: Schema.Boolean }),
})

/** one row of an import, and the fact it became */
const administrativeImportRowView = Schema.Struct({
  rowNo: Schema.Number,
  entryId: Schema.String,
  participant: Schema.Struct({
    id: Schema.String,
    displayName: Schema.String,
    businessNo: Schema.NullOr(Schema.String),
  }),
  /** what the file said, kept as it was written */
  businessNoSnapshot: Schema.NullOr(Schema.String),
  displayNameSnapshot: Schema.NullOr(Schema.String),
  status: administrativeStatus,
  recognition: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      itemRevisionId: Schema.String,
      values: configJson,
      fields: Schema.Array(Schema.Struct({ id: Schema.String, schema: configJson })),
    }),
  ),
})

export const administrativeEndpoints = [
  /**
   * The workbook a recorder fills in, for one question as it stands today.
   *
   * Built rather than stored: a template is a projection of the question's
   * current version, and a stored one is a copy that goes stale the moment
   * somebody edits the paper. The version it was built from rides inside
   * it, which is what lets the import refuse a file filled in against a
   * question that has since moved.
   */
  HttpApiEndpoint.get(
    'administrativeImportTemplate',
    '/assessment/items/:itemId/administrative-import-template',
    {
      params: Schema.Struct({ itemId: uuidInput }),
      success: HttpApiSchema.StreamUint8Array(),
      error: [ItemNotFound, EntryActionRefused, AccessDenied],
    },
  ).middleware(Authenticated),
  /**
   * A door for the workbook itself, separate from the one evidence uses.
   *
   * An import's source file is not material backing a claim: nothing cites
   * it, the attachment authorizer would not know what to make of it, and
   * putting it through the evidence door would mean pretending it is
   * evidence to get it stored.
   */
  HttpApiEndpoint.post(
    'prepareAdministrativeImportUpload',
    '/assessment/batches/:batchId/administrative-import-uploads',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        itemId: uuidInput,
        filename: trimmedName(255),
        declaredMime: boundedText(127),
        /** decimal bytes; a string because numbers this size deserve exactness */
        size: Schema.String.check(Schema.isPattern(/^[1-9]\d{0,11}$/)),
      }),
      success: Schema.Struct({
        reservationId: Schema.String,
        attachmentId: Schema.String,
        grant: Schema.Struct({ driver: Schema.String, payload: configJson }),
        expiresAt: Schema.String,
      }),
      error: [
        BatchNotFound,
        ItemNotFound,
        BatchReadOnly,
        EntryActionRefused,
        AdministrativeImportInvalid,
        AccessDenied,
      ],
    },
  ).middleware(Authenticated),
  // the bytes have arrived; the ticket becomes a staged file, bound to
  // nothing until an import actually succeeds
  HttpApiEndpoint.post(
    'completeAdministrativeImportUpload',
    '/assessment/administrative-import-uploads/:reservationId/complete',
    {
      params: Schema.Struct({ reservationId: uuidInput }),
      success: Schema.Struct({
        id: Schema.String,
        filename: Schema.String,
        declaredMime: Schema.String,
        size: Schema.String,
        status: Schema.String,
      }),
      error: [AttachmentUnavailable, EntryActionRefused, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  /**
   * What this file would do, worked out and thrown away.
   *
   * A preview creates no import: an import is a thing that happened, and
   * nothing has happened yet. The server re-reads the workbook from the
   * staged file rather than taking the browser's word for what is in it -
   * otherwise the original kept as provenance and the rows actually
   * written are two different documents.
   */
  HttpApiEndpoint.post(
    'previewAdministrativeImport',
    '/assessment/batches/:batchId/administrative-import-previews',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        attachmentId: uuidInput,
        itemId: uuidInput,
        expectedItemRevisionId: uuidInput,
        defaultBasis: Schema.optional(boundedText(500)),
      }),
      success: Schema.Struct({
        item: Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          revisionId: Schema.String,
        }),
        summary: Schema.Struct({
          rows: Schema.Number,
          valid: Schema.Number,
          warnings: Schema.Number,
          errors: Schema.Number,
        }),
        rows: Schema.Array(importPreviewRow),
        /** whether committing is offered at all; warnings do not withhold it */
        canCommit: Schema.Boolean,
      }),
      error: [
        BatchNotFound,
        ItemNotFound,
        ItemRevisionConflict,
        BatchReadOnly,
        EntryActionRefused,
        AttachmentUnavailable,
        AdministrativeImportInvalid,
        AdministrativeImportBusy,
        ScoringUnavailable,
        AccessDenied,
      ],
    },
  ).middleware(Authenticated),
  /**
   * The import itself: every row, or none of them.
   *
   * Takes no rows from the client. The preview is a courtesy to the person
   * filling the file in, never an authorization to write what it said - so
   * the server opens the stored workbook again, parses it again, judges it
   * again, and only then writes. All-or-nothing on purpose: an import that
   * skipped the rows it could not manage is an import nobody can explain
   * afterwards.
   */
  HttpApiEndpoint.post(
    'commitAdministrativeImport',
    '/assessment/batches/:batchId/administrative-imports',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        attachmentId: uuidInput,
        itemId: uuidInput,
        expectedItemRevisionId: uuidInput,
        defaultBasis: Schema.optional(boundedText(500)),
        /** the reader has seen the warnings and still wants this */
        confirmWarnings: Schema.optional(Schema.Boolean),
      }),
      success: Schema.Struct({
        importId: Schema.String,
        importedCount: Schema.Number,
      }),
      error: [
        BatchNotFound,
        ItemNotFound,
        ItemRevisionConflict,
        BatchReadOnly,
        EntryActionRefused,
        AttachmentUnavailable,
        AdministrativeImportInvalid,
        AdministrativeImportBusy,
        DeterminationRefused,
        ScoringUnavailable,
        AccessDenied,
      ],
    },
  ).middleware(Authenticated),
  /**
   * The imports of this round, to anybody who may record in it.
   *
   * An import is the round's record - the office decided these facts, the
   * uploader is its provenance - so its history is the round's, whoever
   * made it and whatever became of them. Reading the names in one is a
   * narrower door: the rows and the file ask that the reader reach every
   * person the import names.
   */
  HttpApiEndpoint.get(
    'listAdministrativeImports',
    '/assessment/batches/:batchId/administrative-imports',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({ ...numberedPageQuery }),
      success: numberedPageOf(administrativeImportView),
      error: [BatchNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  /**
   * One import, read by the same rule as the history. An import in a
   * round this reader may not record in answers exactly as one that never
   * existed.
   */
  HttpApiEndpoint.get('getAdministrativeImport', '/assessment/administrative-imports/:importId', {
    params: Schema.Struct({ importId: uuidInput }),
    success: administrativeImportDetail,
    error: [AdministrativeImportNotFound],
  }).middleware(Authenticated),
  // the file's rows in the file's own order, each with the fact it became
  HttpApiEndpoint.get(
    'listAdministrativeImportRows',
    '/assessment/administrative-imports/:importId/rows',
    {
      params: Schema.Struct({ importId: uuidInput }),
      query: Schema.Struct({ ...numberedPageQuery }),
      success: numberedPageOf(administrativeImportRowView),
      error: [AdministrativeImportNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  /**
   * The original workbook: what it is and how to fetch it.
   *
   * The import's own door, not the evidence one. Nothing cites this file,
   * and the evidence authorizer would have to pretend it is material to
   * let anybody read it.
   */
  HttpApiEndpoint.get(
    'describeAdministrativeImportSource',
    '/assessment/administrative-imports/:importId/source',
    {
      params: Schema.Struct({ importId: uuidInput }),
      success: contentDescriptor,
      error: [AdministrativeImportNotFound, AccessDenied, AttachmentUnavailable],
    },
  ).middleware(Authenticated),
  /**
   * Withdrawing what is left of an import, all of it or none.
   *
   * A reversal is a thing that happens to an import, not the import
   * going away: the import stays, the facts it created stay as history,
   * and each of them is withdrawn exactly the way a single one is.
   */
  HttpApiEndpoint.post(
    'reverseAdministrativeImport',
    '/assessment/administrative-imports/:importId/reversals',
    {
      params: Schema.Struct({ importId: uuidInput }),
      payload: Schema.Struct({ reason: boundedText(500) }),
      success: Schema.Struct({ affectedCount: Schema.Number }),
      error: [
        AdministrativeImportNotFound,
        BatchReadOnly,
        EntryActionRefused,
        AdministrativeImportInvalid,
      ],
    },
  ).middleware(Authenticated),
  /**
   * The book of what the institution has recorded in this round.
   *
   * Its own read rather than the general claim list with a filter: the
   * question here is "what has been decided", and the answer wants the
   * person, the question, who signed it and what it was determined to be -
   * none of which a claim-centred view carries. Only `record` and `import`
   * are ever in it.
   *
   * The determination's fields come from the question version it was
   * judged under, never the question as it stands today: a determination
   * read through a schema it was not made against is a determination
   * misread.
   */
  HttpApiEndpoint.get(
    'listAdministrativeEntries',
    '/assessment/batches/:batchId/administrative-entries',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        /** a name or a business number of the person it is about */
        q: Schema.optional(boundedText(100)),
        /** one fact, for a screen opened on it by address */
        entryId: Schema.optional(uuidInput),
        itemId: Schema.optional(uuidInput),
        source: Schema.optional(Schema.Literals(['record', 'import'])),
        status: Schema.optional(administrativeStatus),
        orgNodeIds: Schema.optional(idList),
        orgScope: Schema.optional(Schema.Literals(['self', 'subtree'])),
      }),
      success: numberedPageOf(administrativeEntryView),
      error: [BatchNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  /**
   * Who one administrative finding would reach, and what would refuse it.
   *
   * Arithmetic, not history: nothing is written, and the fingerprint it
   * returns is what the confirmation carries back so the act lands on the
   * people somebody actually looked at.
   */
  HttpApiEndpoint.post(
    'previewAdministrativeRecord',
    '/assessment/batches/:batchId/administrative-record-previews',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        itemId: uuidInput,
        expectedItemRevisionId: uuidInput,
        target: recordTargetInput,
        excludedParticipantIds: Schema.optional(idList),
        payload: Schema.Record(Schema.String, Schema.Unknown),
        recognition: Schema.optional(
          Schema.Struct({ values: Schema.Record(Schema.String, Schema.Unknown) }),
        ),
        basis: boundedText(500),
      }),
      success: Schema.Struct({
        item: Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          revisionId: Schema.String,
        }),
        requestedCount: Schema.Number,
        eligibleCount: Schema.Number,
        blocked: Schema.Array(recordBlockerView),
        targetFingerprint: Schema.String,
      }),
      error: [
        BatchNotFound,
        BatchReadOnly,
        AccessDenied,
        ItemNotFound,
        ItemRevisionConflict,
        DeterminationRefused,
        EntryPayloadInvalid,
        // a selection past the ceiling: refused here as well as at the
        // write, so a reader is never shown a set the write would refuse
        AdministrativeRecordRefused,
        ScoringUnavailable,
      ],
    },
  ).middleware(Authenticated),
  /**
   * What one determination being composed would score, asked while the
   * office is still typing it: no targets, no filing, nothing written.
   * The formula's refusal and a value the contract will not take are met
   * here rather than on the press that files the act for everybody.
   */
  HttpApiEndpoint.post(
    'previewRecordDetermination',
    '/assessment/batches/:batchId/record-determination-previews',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({ itemId: uuidInput, values: configJson }),
      success: Schema.Struct({
        issues: Schema.Array(
          Schema.Struct({ recognitionId: Schema.String, reason: Schema.String }),
        ),
        amount: Schema.NullOr(Schema.String),
        refusal: Schema.NullOr(Schema.String),
      }),
      error: [BatchNotFound, AccessDenied, ItemNotFound, ScoringUnavailable],
    },
  ).middleware(Authenticated),
  /**
   * The act itself: every confirmed person or none of them.
   *
   * The fingerprint names the set that was confirmed and the exclusions
   * say who the caller dropped, which is what lets the server rebuild
   * exactly that set and refuse if it has moved.
   */
  HttpApiEndpoint.post(
    'recordAdministrativeBatch',
    '/assessment/batches/:batchId/administrative-records',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({
        itemId: uuidInput,
        expectedItemRevisionId: uuidInput,
        target: recordTargetInput,
        excludedParticipantIds: Schema.optional(idList),
        expectedTargetFingerprint: boundedText(200),
        /**
         * The press this act comes of, minted by the screen that confirmed
         * it. A retry of the same press is answered with the act it
         * already became rather than writing a second one: the fingerprint
         * above says the same PEOPLE were confirmed, which succeeding does
         * not change.
         */
        idempotencyKey: uuidInput,
        payload: Schema.Record(Schema.String, Schema.Unknown),
        recognition: Schema.optional(
          Schema.Struct({ values: Schema.Record(Schema.String, Schema.Unknown) }),
        ),
        basis: boundedText(500),
      }),
      success: Schema.Struct({ operationId: Schema.String, recordedCount: Schema.Number }),
      error: [
        BatchNotFound,
        BatchReadOnly,
        AccessDenied,
        ItemNotFound,
        ItemRevisionConflict,
        DeterminationRefused,
        EntryPayloadInvalid,
        ScoringUnavailable,
        AdministrativeRecordTargetsChanged,
        AdministrativeRecordFilesNotShareable,
        AdministrativeRecordRefused,
      ],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.get(
    'listAdministrativeRecords',
    '/assessment/batches/:batchId/administrative-records',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({ ...numberedPageQuery }),
      success: numberedPageOf(recordOperationView),
      error: [BatchNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.get(
    'getAdministrativeRecord',
    '/assessment/administrative-records/:operationId',
    {
      params: Schema.Struct({ operationId: uuidInput }),
      /**
       * Where the list of people resumes. An act may name thousands, and
       * the detail used to take the first five hundred and say nothing
       * about the rest - a receipt where a record was asked for.
       */
      query: Schema.Struct({
        rowsCursor: Schema.optional(Schema.String.check(Schema.isMaxLength(MAX_CURSOR_LENGTH))),
      }),
      success: Schema.Struct({
        id: Schema.String,
        batchId: Schema.String,
        itemId: Schema.String,
        itemTitle: Schema.String,
        itemRevisionId: Schema.String,
        targetKind: Schema.String,
        recordedCount: Schema.Number,
        voidedCount: Schema.Number,
        createdAt: Schema.String,
        /** who settled it; the act's own row is the only place this is written */
        actorName: Schema.NullOr(Schema.String),
        /** non-null when there are more people than this page carries */
        rowsNextCursor: Schema.NullOr(Schema.String),
        rows: Schema.Array(
          Schema.Struct({
            entryId: Schema.String,
            participantId: Schema.String,
            displayName: Schema.String,
            businessNo: Schema.NullOr(Schema.String),
            status: Schema.String,
          }),
        ),
        events: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            kind: Schema.String,
            reason: Schema.NullOr(Schema.String),
            affectedCount: Schema.Number,
            actorName: Schema.NullOr(Schema.String),
            createdAt: Schema.String,
          }),
        ),
      }),
      error: [AdministrativeRecordNotFound, BadRequest],
    },
  ).middleware(Authenticated),
  /** taking a whole act back, along the rows it actually wrote */
  HttpApiEndpoint.post(
    'reverseAdministrativeRecord',
    '/assessment/administrative-records/:operationId/reversals',
    {
      params: Schema.Struct({ operationId: uuidInput }),
      payload: Schema.Struct({ reason: boundedText(500) }),
      success: Schema.Struct({ affectedCount: Schema.Number }),
      error: [
        AdministrativeRecordNotFound,
        BatchReadOnly,
        EntryActionRefused,
        AdministrativeRecordRefused,
      ],
    },
  ).middleware(Authenticated),
] as const
