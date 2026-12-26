import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import { BadRequest, boundedText, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BatchNotFound,
  BatchReadOnly,
  EntryNotFound,
  EntryPayloadInvalid,
  ExportTooLarge,
  FindingChanged,
  ItemNotFound,
} from '../errors.ts'
import { FINDING_KINDS } from '../round-claims/finding-kinds.ts'
import { CLAIM_STATES } from '../round-claims/states.ts'
import { VERDICTS } from '../round-claims/verdicts.ts'
import { tableField, tableFilter, tableFrame, tableQuery } from './claims-table.ts'
import {
  actionAvailability,
  claimName,
  configJson,
  idListUpTo,
  isoInstant,
  responseWithin,
  stepName,
} from './shared.ts'

// Every claim of a round, for whoever answers for them.

/** as many people as are looked at together */
const peopleQuery = { people: Schema.optional(idListUpTo(50)) }

/** somebody whose claims are looked for */
const claimant = Schema.Struct({
  participantId: Schema.String,
  name: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
})

/** whose a claim is and which, the same on every line that names one */
const claimOf = {
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  participantId: Schema.String,
  participantName: Schema.String,
  unitName: Schema.NullOr(Schema.String),
  /** what the claim is called, in the parts every list draws it from */
  name: claimName,
}

/** what staff may put right about a claim, and why not where it cannot be */
export const claimCorrections = Schema.Struct({
  returnForRevision: actionAvailability,
  reopen: actionAvailability,
  redetermine: actionAvailability,
})

export const claimLine = Schema.Struct({
  ...claimOf,
  businessNo: Schema.NullOr(Schema.String),
  /** the field the words looked for are in, when the line shows them nowhere else */
  found: Schema.NullOr(Schema.Struct({ name: Schema.String, value: Schema.String })),
  filedAt: Schema.String,
  /** what it counts for; null where it counts for nothing, or nobody can say now */
  worth: Schema.NullOr(Schema.String),
  /** what it says in the columns of its question's fields, by their keys */
  cells: Schema.Record(Schema.String, Schema.String),
  /** what was filed where it was determined as something else, by the same keys */
  was: Schema.Record(Schema.String, Schema.String),
  state: Schema.Literals(CLAIM_STATES),
  /** the office recorded it, and nobody filed it */
  recorded: Schema.Boolean,
  /** what its owner has to do, and until when */
  wants: Schema.NullOr(Schema.Literals(['supplement', 'revision', 'submission'])),
  dueAt: Schema.NullOr(Schema.String),
  decidedAt: Schema.NullOr(Schema.String),
  /** why it was refused or sent back */
  reason: Schema.NullOr(Schema.String),
  /** the steps behind it, how many there are, and the one it stands at */
  done: Schema.Number,
  total: Schema.Number,
  step: Schema.NullOr(stepName),
  waitingSince: Schema.NullOr(Schema.String),
  corrections: claimCorrections,
})

const actLine = Schema.Struct({
  ...claimOf,
  id: Schema.String,
  at: Schema.String,
  verdict: Schema.Literals(VERDICTS),
  by: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) })),
  step: Schema.NullOr(stepName),
  businessNo: Schema.NullOr(Schema.String),
  /** the reason picked, and what was said beside it */
  reason: Schema.NullOr(Schema.String),
  comment: Schema.NullOr(Schema.String),
  /** what was determined otherwise than what was put to them */
  change: Schema.NullOr(
    Schema.Struct({
      fields: Schema.Array(Schema.Struct({ id: Schema.String, schema: configJson })),
      was: configJson,
      is: configJson,
      /** a decided claim turned from one conclusion to the other */
      turned: Schema.NullOr(Schema.Literals(['passed', 'refused'])),
    }),
  ),
  /** how long its step had been the one to act, in milliseconds */
  took: Schema.NullOr(Schema.Number),
})

/** how much there is of one kind on a question, with a few of them by name */
const foundOn = Schema.Struct({
  itemId: Schema.String,
  many: Schema.Number,
  names: Schema.Array(Schema.String),
})

/** the same of claims determined differently: in which field, and whether it asks for a look by itself */
const differOn = Schema.Struct({ ...foundOn.fields, on: Schema.String, calls: Schema.Boolean })

const foundLine = Schema.Struct({
  ...claimOf,
  status: Schema.String,
  filedAt: Schema.String,
  /** what it says in the field that is compared, and what was filed there where that is something else */
  said: Schema.NullOr(Schema.String),
  was: Schema.NullOr(Schema.String),
  why: Schema.NullOr(Schema.String),
  byName: Schema.NullOr(Schema.String),
  determinedAt: Schema.NullOr(Schema.String),
})

const findingsOf = Schema.Struct({
  /** those not looked at yet first, the largest of them first */
  items: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      /** what it consists of: sent back when it is noted as looked at */
      stamp: Schema.String,
      /** whose name the claims share, or the file's */
      name: Schema.String,
      /** what they say in each field they were laid together by, as most of them write it */
      words: Schema.Array(Schema.String),
      /** the other ways it was written, as far as there are not too many, and how many there are */
      others: Schema.Array(Schema.Array(Schema.String)),
      ways: Schema.Number,
      values: Schema.Array(Schema.Struct({ said: Schema.String, many: Schema.Number })),
      many: Schema.Number,
      people: Schema.Number,
      /** the claims to look at: where determinations differ, the ones that are not as most are */
      claims: Schema.Array(foundLine),
      /** how many more of those there are than are listed */
      more: Schema.Number,
      checked: Schema.NullOr(
        Schema.Struct({ at: Schema.String, byName: Schema.NullOr(Schema.String) }),
      ),
    }),
  ),
  /** how many there are in all, of which the first are given */
  many: Schema.Number,
  /** those nobody has looked at, listed or not: how many they are, and the claims and people in them */
  open: Schema.Struct({ many: Schema.Number, claims: Schema.Number, people: Schema.Number }),
})

const fieldKey = boundedText(128)
/** as many fields as claims are laid together by at the most */
const laidBy = Schema.Array(fieldKey).check(Schema.isMaxLength(20))

/** as many claims as are acted on at once */
const several = Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** what came of an act on several claims, for each of them */
const actedOn = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      entryId: Schema.String,
      /** why it was not done; null where it was */
      refused: Schema.NullOr(Schema.String),
    }),
  ),
})

export const roundClaimEndpoints = [
  // How many claims there are on each question, and how much was done with
  // them: what the page lists beside itself before any claim is looked at.
  HttpApiEndpoint.get('getClaimContents', '/assessment/batches/:batchId/claims/contents', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(peopleQuery),
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          itemId: Schema.String,
          all: Schema.Number,
          /** the ones out for review, whether or not somebody can judge them */
          review: Schema.Number,
        }),
      ),
      acts: Schema.Number,
      /** the people asked about, for their names to stand where they are named */
      people: Schema.Array(claimant),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listClaims', '/assessment/batches/:batchId/claims', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...tableQuery,
      ...peopleQuery,
      /**
       * The fields to read, by their keys: the usual ones where none is named,
       * and every one there is for a star.
       */
      columns: Schema.optional(boundedText(4000)),
      /** what was determined where it was, or only what was filed */
      basis: Schema.optional(Schema.Literals(['determined', 'filed'])),
    }),
    success: Schema.Struct({ items: Schema.Array(claimLine), ...tableFrame }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // One claim as its line in the table would say it, wherever it was met: a
  // claim that is in no list any more is still told as it stands.
  HttpApiEndpoint.get('getClaim', '/assessment/batches/:batchId/claims/:entryId', {
    params: Schema.Struct({ batchId: uuidInput, entryId: uuidInput }),
    success: Schema.Struct({ claim: claimLine }),
    error: [BatchNotFound, EntryNotFound, AccessDenied],
  }).middleware(Authenticated),
  // Whose claims a few words may mean, while somebody is still typing them.
  HttpApiEndpoint.get('findClaimants', '/assessment/batches/:batchId/claims/people', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...peopleQuery,
      search: boundedText(200),
      itemId: Schema.optional(uuidInput),
      among: Schema.optional(Schema.Literals(['claims', 'acts'])),
    }),
    success: Schema.Struct({
      /** how many of what is looked through hold the words */
      many: Schema.Number,
      people: Schema.Array(Schema.Struct({ ...claimant.fields, many: Schema.Number })),
      /** how many people there are in all, of whom the closest are given */
      found: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // Every act of review of the round, whoever did it (§32.123 ③).
  HttpApiEndpoint.get('listRoundActs', '/assessment/batches/:batchId/claims/acts', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...tableQuery,
      ...peopleQuery,
      /** from this instant on */
      since: Schema.optional(isoInstant),
    }),
    success: Schema.Struct({
      items: Schema.Array(actLine),
      ...tableFrame,
      /** whoever acted at all, for a column of ids to be read as names */
      doers: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.NullOr(Schema.String),
          many: Schema.Number,
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // What is worth another look, over all the questions of the round.
  HttpApiEndpoint.get('getRoundFindings', '/assessment/batches/:batchId/claims/findings', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      /** the ones that ask for a look before those that do not */
      differ: Schema.Array(differOn),
      again: Schema.Array(foundOn),
      files: Schema.Array(foundOn),
      moved: Schema.Array(foundOn),
      /** each file counted once, whichever questions it was handed in under */
      sharedFiles: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'getQuestionFindings',
    '/assessment/batches/:batchId/claims/findings/:itemId',
    {
      params: Schema.Struct({ batchId: uuidInput, itemId: uuidInput }),
      query: Schema.Struct({
        ...peopleQuery,
        /** the fields claims are laid together by, with commas between, and the one they are compared in */
        by: Schema.optional(boundedText(2600)),
        on: Schema.optional(fieldKey),
        /** how many of each kind are listed, a hundred where it does not say */
        limit: Schema.optional(Schema.String),
      }),
      success: Schema.Struct({
        /** how claims are compared; null where nothing on the question can be */
        compared: Schema.NullOr(
          Schema.Struct({
            by: Schema.Array(Schema.String),
            on: Schema.String,
            /** whether what differs there asks for a look by itself */
            calls: Schema.Boolean,
            /** every field they may be compared in: how many names more than one claim has, and in how many of those they differ */
            fields: Schema.Array(
              Schema.Struct({
                column: Schema.String,
                compared: Schema.Number,
                differing: Schema.Number,
              }),
            ),
          }),
        ),
        /** what may be chosen for either */
        by: Schema.Array(tableField),
        on: Schema.Array(tableField),
        differ: Schema.NullOr(findingsOf),
        again: Schema.NullOr(findingsOf),
        files: Schema.NullOr(findingsOf),
        /** the claims determined as something else than was filed, field by field */
        moved: Schema.NullOr(
          Schema.Array(
            Schema.Struct({
              column: Schema.String,
              many: Schema.Number,
              /** the latest of them */
              claims: Schema.Array(foundLine),
            }),
          ),
        ),
        /** each claim counted once */
        movedClaims: Schema.Number,
      }),
      error: [BatchNotFound, ItemNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  // The same act on several claims, each done or refused by itself.
  HttpApiEndpoint.post('returnClaims', '/assessment/batches/:batchId/claims/returns', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      entryIds: several,
      reason: trimmedName(500),
      /** how long their owners have, where the round sets deadlines */
      within: Schema.optional(responseWithin),
    }),
    success: actedOn,
    error: [BatchNotFound, BatchReadOnly, AccessDenied, EntryPayloadInvalid],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('reopenClaims', '/assessment/batches/:batchId/claims/reopenings', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({ entryIds: several, reason: trimmedName(2000) }),
    success: actedOn,
    error: [BatchNotFound, BatchReadOnly, AccessDenied],
  }).middleware(Authenticated),
  // A copy of a list as a workbook. Asked for rather than fetched: that one
  // was taken is written down (§18).
  HttpApiEndpoint.post('exportClaims', '/assessment/batches/:batchId/claims/exports', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      of: Schema.Literals(['claims', 'acts']),
      /** only these, whatever the list says */
      ids: Schema.optional(Schema.Array(uuidInput).check(Schema.isMaxLength(2000))),
      itemId: Schema.optional(uuidInput),
      people: Schema.optional(Schema.Array(uuidInput).check(Schema.isMaxLength(50))),
      unitId: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(200)),
      filter: tableFilter,
      sort: Schema.optional(boundedText(128)),
      since: Schema.optional(isoInstant),
      /** the fields shown, by their keys; every one, and what was filed beside what was determined, where none is named */
      columns: Schema.optional(boundedText(4000)),
      /** the acts of review on every claim as well, on a sheet of their own */
      course: Schema.Boolean,
      /** a sheet for each unit, or for each reviewer, instead of one */
      sheets: Schema.Literals(['one', 'each']),
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [BatchNotFound, AccessDenied, BadRequest, ExportTooLarge],
  }).middleware(Authenticated),
  // Somebody has looked at one of them, as it was then.
  HttpApiEndpoint.put('checkFinding', '/assessment/batches/:batchId/claims/findings', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      itemId: uuidInput,
      kind: Schema.Literals(FINDING_KINDS),
      finding: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
      stamp: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
      by: Schema.optional(laidBy),
      on: Schema.optional(fieldKey),
      /** false takes the note back */
      checked: Schema.Boolean,
    }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [BatchNotFound, BatchReadOnly, ItemNotFound, AccessDenied, FindingChanged],
  }).middleware(Authenticated),
]
