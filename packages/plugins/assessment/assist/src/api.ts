import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { BadRequest, pageQuery, uuidInput } from '@qualy/api-kit/schema'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound, BatchReadOnly, ItemConfigInvalid } from '@qualy/plugin-assessment/errors'
import {
  AssistCandidateChanged,
  AssistCandidateNotAdoptable,
  AssistCandidateNotFound,
  AssistInputInvalid,
  AssistRunNotFound,
  AssistUnavailable,
} from './errors.ts'
import { ItemProposal } from './proposal.ts'

// Proposed questions, as definitions only. Paths are frozen.
//
// Every endpoint answers to the batch's administration, asked again on each
// call. Starting a run returns at once; the run is read back until it ends.

const runView = Schema.Struct({
  id: Schema.String,
  status: Schema.Literals(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  createdAt: Schema.String,
  finishedAt: Schema.NullOr(Schema.String),
  errorCode: Schema.NullOr(Schema.String),
  steps: Schema.Array(Schema.Struct({ code: Schema.String, at: Schema.String })),
})

const blocker = Schema.Literals([
  'needs-formula',
  'value-missing',
  'unresolved-blocking',
  'group-required',
  'policy-required',
])

const candidateView = Schema.Struct({
  id: Schema.String,
  revision: Schema.Number,
  author: Schema.Literals(['model', 'person']),
  proposal: ItemProposal,
  scoreGroupId: Schema.NullOr(Schema.String),
  policyItemId: Schema.NullOr(Schema.String),
  level: Schema.Literals(['blocked', 'check-failed', 'needs-review', 'adoptable', 'adopted']),
  blockers: Schema.Array(blocker),
  issues: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
  adoption: Schema.NullOr(
    Schema.Struct({ itemId: Schema.String, revision: Schema.Number, adoptedAt: Schema.String }),
  ),
})

const availability = Schema.Union([
  Schema.Struct({ state: Schema.Literal('ready'), images: Schema.Boolean }),
  Schema.Struct({
    state: Schema.Literals(['tenant-disabled', 'needs-confirmation', 'unconfigured']),
  }),
])

/** the rules to read: pasted text, or one picture as base64 */
const proposalInput = Schema.Union([
  Schema.Struct({ text: Schema.String.check(Schema.isMaxLength(40_000)) }),
  Schema.Struct({
    image: Schema.Struct({
      mediaType: Schema.String.check(Schema.isMaxLength(63)),
      data: Schema.String.check(Schema.isMaxLength(1_500_000)),
    }),
  }),
])

export const assistApiGroup = HttpApiGroup.make('assist')
  .add(
    HttpApiEndpoint.get('listItemProposals', '/assist/batches/:batchId/item-proposals', {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct(pageQuery),
      success: Schema.Struct({
        availability,
        items: Schema.Array(runView),
        nextCursor: Schema.NullOr(Schema.String),
      }),
      error: [BatchNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('startItemProposal', '/assist/batches/:batchId/item-proposals', {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: proposalInput,
      success: runView,
      error: [BatchNotFound, AccessDenied, AssistUnavailable, AssistInputInvalid, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getItemProposal', '/assist/item-proposals/:runId', {
      params: Schema.Struct({ runId: uuidInput }),
      success: Schema.Struct({
        run: runView,
        candidates: Schema.Array(candidateView),
        options: Schema.Struct({
          groups: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
          policySources: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String })),
        }),
      }),
      error: [AssistRunNotFound, BatchNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('reviseItemCandidate', '/assist/item-candidates/:candidateId', {
      params: Schema.Struct({ candidateId: uuidInput }),
      payload: Schema.Struct({
        expectedRevision: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
        proposal: ItemProposal,
        scoreGroupId: Schema.NullOr(uuidInput),
        policyItemId: Schema.NullOr(uuidInput),
      }),
      success: candidateView,
      error: [
        AssistCandidateNotFound,
        AssistCandidateChanged,
        BatchNotFound,
        AccessDenied,
        BadRequest,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('adoptItemCandidate', '/assist/item-candidates/:candidateId/adopt', {
      params: Schema.Struct({ candidateId: uuidInput }),
      payload: Schema.Struct({
        revision: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
        idempotencyKey: uuidInput,
      }),
      success: Schema.Struct({ itemId: Schema.String }),
      error: [
        AssistCandidateNotFound,
        AssistCandidateChanged,
        AssistCandidateNotAdoptable,
        AssistUnavailable,
        BatchNotFound,
        BatchReadOnly,
        ItemConfigInvalid,
        AccessDenied,
        BadRequest,
      ],
    }).middleware(Authenticated),
  )
