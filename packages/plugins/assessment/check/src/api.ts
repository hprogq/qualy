import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { CheckTooLate } from './errors.ts'

// One decision and nothing else: whether a round has it. What somebody says to
// it is theirs and kept with everything they agree to, and what is found is
// read at the review desk, through the door every adviser uses.

const round = { params: Schema.Struct({ batchId: uuidInput }) }

/** what people are told, term by term: the first word of a key says what kind of term it is */
const terms = Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String }))

const roundNamed = { id: Schema.String, name: Schema.String }

const policy = Schema.Struct({
  enabled: Schema.Boolean,
  /** the other rounds a claim is held against besides its own; null where it is held against none */
  repeats: Schema.NullOr(
    Schema.Struct({
      rounds: Schema.Array(Schema.Struct(roundNamed)),
      /** whether the institution has confirmed what that takes */
      open: Schema.Boolean,
    }),
  ),
  /** whether the institution has it open */
  open: Schema.Boolean,
  /** whether it may still be turned on in this round */
  mayEnable: Schema.Boolean,
  /** when claims begin to be handed in; null while nobody has set it */
  filingFrom: Schema.NullOr(Schema.String),
  filing: Schema.Boolean,
  /** how many people said what to it by now */
  agreed: Schema.Number,
  declined: Schema.Number,
  /** claims held against their material, and those that could not be */
  checked: Schema.Number,
  failed: Schema.Number,
  terms,
})

export const checkApiGroup = HttpApiGroup.make('assessmentCheck').add(
  HttpApiEndpoint.get('getCheckPolicy', '/assessment/batches/:batchId/checks/policy', {
    ...round,
    success: policy,
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putCheckPolicy', '/assessment/batches/:batchId/checks/policy', {
    ...round,
    payload: Schema.Struct({
      enabled: Schema.Boolean,
      repeats: Schema.NullOr(
        Schema.Struct({ batchIds: Schema.Array(uuidInput).check(Schema.isMaxLength(100)) }),
      ),
    }),
    success: policy,
    error: [BatchNotFound, AccessDenied, CheckTooLate],
  }).middleware(Authenticated),
  // the rounds people of this one are in as well, among those the reader may see
  HttpApiEndpoint.get('listCheckRounds', '/assessment/batches/:batchId/checks/rounds', {
    ...round,
    query: Schema.Struct({
      ...numberedPageQuery,
      search: Schema.optional(boundedText(100)),
    }),
    success: numberedPageOf(Schema.Struct({ ...roundNamed, people: Schema.Number })),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
)
