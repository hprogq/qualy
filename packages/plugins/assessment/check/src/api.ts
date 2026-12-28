import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { CheckTermsChanged, CheckTooLate, CheckUnavailable } from './errors.ts'

// Two decisions and nothing else: whether a round has it, and whether
// somebody's own claims are to be read. What is found is read at the review
// desk, through the door every adviser uses.

const round = { params: Schema.Struct({ batchId: uuidInput }) }

/** what is asked of people, term by term: the first word of a key says what kind of term it is */
const terms = Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String }))

const choice = Schema.Struct({
  /** nothing until they said something */
  choice: Schema.NullOr(Schema.Literals(['agreed', 'declined', 'withdrawn'])),
  madeAt: Schema.NullOr(Schema.String),
  /** whether what they agreed to still covers what would be done now */
  holds: Schema.Boolean,
  terms,
  /** the word that says which terms these were */
  digest: Schema.String,
})

const policy = Schema.Struct({
  enabled: Schema.Boolean,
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
  // most rounds have no such thing, and everybody's own page asks: that there
  // is nothing to be said to is an answer, and no refusal
  HttpApiEndpoint.get('getCheckChoice', '/assessment/batches/:batchId/checks/choice', {
    ...round,
    success: Schema.Struct({ mine: Schema.NullOr(choice) }),
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putCheckChoice', '/assessment/batches/:batchId/checks/choice', {
    ...round,
    payload: Schema.Union([
      Schema.Struct({ choice: Schema.Literal('agreed'), digest: Schema.String }),
      Schema.Struct({ choice: Schema.Literals(['declined', 'withdrawn']) }),
    ]),
    success: choice,
    error: [CheckUnavailable, CheckTermsChanged],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getCheckPolicy', '/assessment/batches/:batchId/checks/policy', {
    ...round,
    success: policy,
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putCheckPolicy', '/assessment/batches/:batchId/checks/policy', {
    ...round,
    payload: Schema.Struct({ enabled: Schema.Boolean }),
    success: policy,
    error: [BatchNotFound, AccessDenied, CheckTooLate],
  }).middleware(Authenticated),
)
