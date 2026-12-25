import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AdministrativeRecordFilesNotShareable,
  AdministrativeRecordRefused,
  AdministrativeRecordTargetsChanged,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryNotFound,
  EntryPayloadInvalid,
  ExportTooLarge,
  ItemNotFound,
  ItemRevisionConflict,
  OfficeActNotFound,
  ScoringUnavailable,
} from '../errors.ts'
import { OFFICE_ACT_KINDS } from '../office/kinds.ts'
import { stoodUnits, tableField, tableFrame, tableQuery } from './claims-table.ts'
import { MAX_NUMBERS_PASTED, MAX_REVOKED } from './limits.ts'
import { claimLine } from './round-claims.ts'
import { actionAvailability, claimName, idsUpTo } from './shared.ts'

// What the office records in a round itself: the records, who has none yet,
// what was taken back, what was done and when - and making more of them.

const round = Schema.Struct({ batchId: uuidInput })
const onQuestion = Schema.Struct({ batchId: uuidInput, itemId: uuidInput })

/** one act that recorded something, as a list is narrowed to it: what kind of act, and which */
const recordingAct = Schema.String.check(Schema.isPattern(/^(record|import):[0-9a-f-]{36}$/))

const besideQuery = {
  itemId: Schema.optional(uuidInput),
  unitId: Schema.optional(uuidInput),
  search: Schema.optional(boundedText(200)),
}

/** what the office recorded, as a line of a list and as what is open over it */
const recordLine = Schema.Struct({
  ...claimLine.fields,
  /** why it was recorded: nothing is, without saying so */
  basis: Schema.NullOr(Schema.String),
  recordedAt: Schema.String,
  recordedBy: Schema.NullOr(Schema.String),
  /** the act it came of, how many that recorded, and the row of the file it was in */
  act: Schema.NullOr(
    Schema.Struct({
      by: Schema.Literals(['record', 'import']),
      id: Schema.String,
      at: Schema.String,
      byName: Schema.NullOr(Schema.String),
      many: Schema.Number,
      rowNo: Schema.NullOr(Schema.Number),
    }),
  ),
  revoke: actionAvailability,
})

const personLine = {
  participantId: Schema.String,
  name: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitId: Schema.String,
  unitName: Schema.NullOr(Schema.String),
}

/** somebody who could be recorded on, and why not where they cannot be now */
const targetPerson = Schema.Struct({
  ...personLine,
  /** what they have on the question already, whoever filed it */
  has: Schema.Number,
  refused: Schema.NullOr(Schema.String),
})

const actView = {
  id: Schema.String,
  kind: Schema.Literals(OFFICE_ACT_KINDS),
  at: Schema.String,
  byName: Schema.NullOr(Schema.String),
  itemId: Schema.String,
  itemTitle: Schema.String,
  /** how many records it made or took back, and how many of the ones it made still stand */
  many: Schema.Number,
  left: Schema.Number,
  /** the reader records on everybody in it; what it says waits for that */
  whole: Schema.Boolean,
  name: claimName,
  reason: Schema.NullOr(Schema.String),
  filename: Schema.NullOr(Schema.String),
  entryId: Schema.NullOr(Schema.String),
}

/** the people somebody chose: whole units less a few, and people one by one */
const target = Schema.Struct({
  units: Schema.optional(
    Schema.Array(Schema.Struct({ unitId: uuidInput, whole: Schema.Boolean })).check(
      Schema.isMaxLength(2000),
    ),
  ),
  except: Schema.optional(idsUpTo(5000)),
  people: Schema.optional(idsUpTo(5000)),
})

export const officeEndpoints = [
  // How far each question has got, before any record is looked at.
  HttpApiEndpoint.get('getOfficeContents', '/assessment/batches/:batchId/office', {
    params: round,
    success: Schema.Struct({
      items: Schema.Array(Schema.Struct({ itemId: Schema.String, recorded: Schema.Number })),
      /** how many people the reader may record on */
      people: Schema.Number,
      acts: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('countBesideRecords', '/assessment/batches/:batchId/office/counts', {
    params: round,
    query: Schema.Struct(besideQuery),
    success: Schema.Struct({
      /** the people nothing is recorded for; null where no question is open */
      open: Schema.NullOr(Schema.Number),
      revoked: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listOfficeRecords', '/assessment/batches/:batchId/office/records', {
    params: round,
    query: Schema.Struct({
      ...tableQuery,
      columns: Schema.optional(boundedText(4000)),
      /** only what one act recorded */
      act: Schema.optional(recordingAct),
    }),
    success: Schema.Struct({ items: Schema.Array(recordLine), ...tableFrame }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // One record as its line would say it, wherever it was met: one that was
  // taken back is still told as it stands.
  HttpApiEndpoint.get('getOfficeRecord', '/assessment/batches/:batchId/office/records/:entryId', {
    params: Schema.Struct({ batchId: uuidInput, entryId: uuidInput }),
    success: Schema.Struct({ record: recordLine }),
    error: [BatchNotFound, EntryNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listUnrecorded', '/assessment/batches/:batchId/office/open/:itemId', {
    params: onQuestion,
    query: Schema.Struct({
      ...numberedPageQuery,
      unitId: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(200)),
    }),
    success: Schema.Struct({
      ...numberedPageOf(
        Schema.Struct({ ...targetPerson.fields, above: Schema.NullOr(Schema.String) }),
      ).fields,
      /** where all of them stand, whichever unit the list is narrowed to */
      units: stoodUnits,
    }),
    error: [BatchNotFound, AccessDenied, ItemNotFound, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listRevokedRecords', '/assessment/batches/:batchId/office/revoked', {
    params: round,
    query: Schema.Struct({ ...numberedPageQuery, ...besideQuery }),
    success: Schema.Struct({
      ...numberedPageOf(
        Schema.Struct({
          entryId: Schema.String,
          itemId: Schema.String,
          itemTitle: Schema.String,
          participantId: Schema.String,
          participantName: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
          unitName: Schema.NullOr(Schema.String),
          name: claimName,
          at: Schema.String,
          byName: Schema.NullOr(Schema.String),
          reason: Schema.NullOr(Schema.String),
        }),
      ).fields,
      units: stoodUnits,
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // What was done, one line for each time: recorded, brought in from a file,
  // taken back, determined anew.
  HttpApiEndpoint.get('listOfficeActs', '/assessment/batches/:batchId/office/acts', {
    params: round,
    query: Schema.Struct({ ...pageQuery, search: Schema.optional(boundedText(200)) }),
    success: pageOf(Schema.Struct(actView)),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getOfficeAct', '/assessment/batches/:batchId/office/acts/:actId', {
    params: Schema.Struct({ batchId: uuidInput, actId: uuidInput }),
    success: Schema.Struct({
      ...actView,
      /** what was recorded for everybody alike, field by field */
      fields: Schema.Array(tableField),
      cells: Schema.Record(Schema.String, Schema.String),
      /** the first of its people, of those the reader records on, and how many those are */
      people: Schema.Array(
        Schema.Struct({
          entryId: Schema.String,
          participantId: Schema.String,
          name: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
          unitName: Schema.NullOr(Schema.String),
          gone: Schema.Boolean,
        }),
      ),
      reached: Schema.Number,
      revoke: actionAvailability,
    }),
    error: [BatchNotFound, AccessDenied, OfficeActNotFound],
  }).middleware(Authenticated),
  // Whom a determination can be made about, unit by unit.
  HttpApiEndpoint.get('getRecordTargets', '/assessment/batches/:batchId/office/targets/:itemId', {
    params: onQuestion,
    success: Schema.Struct({
      units: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          parentId: Schema.NullOr(Schema.String),
          /** whoever stands at it itself: who can be recorded on, who has as much as they may, and the others */
          free: Schema.Number,
          full: Schema.Number,
          shut: Schema.Number,
        }),
      ),
      /** why nobody can be recorded on now, where it is the stage that says so */
      shut: Schema.NullOr(Schema.String),
      maxEntries: Schema.NullOr(Schema.Number),
    }),
    error: [BatchNotFound, AccessDenied, ItemNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'findRecordTargets',
    '/assessment/batches/:batchId/office/targets/:itemId/people',
    {
      params: onQuestion,
      query: Schema.Struct({
        unitId: Schema.optional(uuidInput),
        search: Schema.optional(boundedText(200)),
      }),
      success: Schema.Struct({
        people: Schema.Array(targetPerson),
        /** how many there are, of whom the first are given */
        many: Schema.Number,
      }),
      error: [BatchNotFound, AccessDenied, ItemNotFound],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post(
    'findRecordTargetsByNumber',
    '/assessment/batches/:batchId/office/targets/:itemId/people',
    {
      params: onQuestion,
      payload: Schema.Struct({
        numbers: Schema.Array(
          Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
        ).check(Schema.isMaxLength(MAX_NUMBERS_PASTED)),
      }),
      success: Schema.Struct({
        people: Schema.Array(targetPerson),
        /** nobody the reader may record on has these */
        missing: Schema.Array(Schema.String),
      }),
      error: [BatchNotFound, AccessDenied, ItemNotFound],
    },
  ).middleware(Authenticated),
  /**
   * Who a choice comes to now. Arithmetic, not history: nothing is written,
   * and the stamp is what the confirmation carries back so the act lands on
   * the people somebody actually looked at.
   */
  HttpApiEndpoint.post(
    'previewRecordTargets',
    '/assessment/batches/:batchId/office/target-previews',
    {
      params: round,
      payload: Schema.Struct({ itemId: uuidInput, target }),
      success: Schema.Struct({
        people: Schema.Number,
        /** whoever was named and cannot be recorded on now */
        refused: Schema.Array(
          Schema.Struct({ participantId: Schema.String, reason: Schema.String }),
        ),
        stamp: Schema.String,
      }),
      error: [
        BatchNotFound,
        BatchReadOnly,
        AccessDenied,
        ItemNotFound,
        AdministrativeRecordRefused,
      ],
    },
  ).middleware(Authenticated),
  /** one determination made about everybody chosen, or about nobody */
  HttpApiEndpoint.post('recordForPeople', '/assessment/batches/:batchId/office/records', {
    params: round,
    payload: Schema.Struct({
      itemId: uuidInput,
      expectedItemRevisionId: uuidInput,
      target,
      stamp: boundedText(200),
      /**
       * The press this act comes of, minted by the screen that confirmed
       * it. A retry of the same press is answered with the act it already
       * became rather than writing a second one.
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
  }).middleware(Authenticated),
  /** several records taken back as one act; whichever cannot be is told of and left as it was */
  HttpApiEndpoint.post('revokeRecords', '/assessment/batches/:batchId/office/revocations', {
    params: round,
    payload: Schema.Struct({
      entryIds: Schema.Array(uuidInput).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(MAX_REVOKED),
      ),
      reason: boundedText(500),
    }),
    success: Schema.Struct({
      revoked: Schema.Number,
      refused: Schema.Array(Schema.Struct({ entryId: Schema.String, why: Schema.String })),
    }),
    error: [BatchNotFound, BatchReadOnly, AccessDenied, EntryActionRefused],
  }).middleware(Authenticated),
  // A copy of a list as a workbook; that one was taken is written down (§18).
  HttpApiEndpoint.post('exportOfficeRecords', '/assessment/batches/:batchId/office/exports', {
    params: round,
    payload: Schema.Struct({
      /** only these, whatever the list says */
      ids: Schema.optional(Schema.Array(uuidInput).check(Schema.isMaxLength(2000))),
      itemId: Schema.optional(uuidInput),
      unitId: Schema.optional(uuidInput),
      act: Schema.optional(recordingAct),
      search: Schema.optional(boundedText(200)),
      filter: Schema.optional(boundedText(4000)),
      sort: Schema.optional(boundedText(128)),
      /** the fields shown, by their keys; every one of them where none is named */
      columns: Schema.optional(boundedText(4000)),
      sheets: Schema.Literals(['one', 'each']),
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [BatchNotFound, AccessDenied, BadRequest, ExportTooLarge],
  }).middleware(Authenticated),
] as const
