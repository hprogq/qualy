import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import { BadRequest, boundedText, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { contentDescriptor } from '@qualy/plugin-storage/content'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AdministrativeImportBusy,
  AdministrativeImportInvalid,
  AdministrativeImportNotFound,
  AdministrativeRecordNotFound,
  AdministrativeRecordRefused,
  AttachmentUnavailable,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { configJson } from './shared.ts'

// What staff record themselves: one determination for several people, and a
// file of them.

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
      /** with nobody in it, with whoever has nothing recorded yet, or with everybody */
      query: Schema.Struct({ people: Schema.optional(Schema.Literals(['none', 'open', 'all'])) }),
      success: HttpApiSchema.StreamUint8Array(),
      error: [ItemNotFound, EntryActionRefused, AccessDenied],
    },
  ).middleware(Authenticated),
  // What the workbook asks for, column by column, before anybody takes one.
  HttpApiEndpoint.get(
    'describeAdministrativeImportColumns',
    '/assessment/items/:itemId/administrative-import-columns',
    {
      params: Schema.Struct({ itemId: uuidInput }),
      success: Schema.Struct({
        columns: Schema.Array(
          Schema.Struct({
            kind: Schema.Literals(['number', 'name', 'evidence', 'recognition', 'basis']),
            /** the field it is, by the key a row's values are told under; empty for the others */
            key: Schema.String,
            /** the words at the top of the column */
            name: Schema.String,
            must: Schema.Boolean,
            type: Schema.NullOr(
              Schema.Literals(['text', 'integer', 'decimal', 'date', 'choice', 'boolean']),
            ),
            choices: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
          }),
        ),
        mostRows: Schema.Number,
        /** a list cannot carry what the question insists on */
        refused: Schema.NullOr(Schema.Literal('attachment-required')),
      }),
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
          /** rows that name somebody and say nothing of them, which are passed over */
          blank: Schema.Number,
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
