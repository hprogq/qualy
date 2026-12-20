import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { BadRequest, pageQuery, uuidInput } from '@qualy/api-kit/schema'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound, BatchReadOnly, ItemConfigInvalid } from '@qualy/plugin-assessment/errors'
import {
  FormulaAuthoringBusy,
  FormulaCompileUnavailable,
  FormulaDetailsConflict,
  FormulaFunctionNotFound,
  FormulaSourceTooLarge,
  FormulaTestsTooLarge,
} from '@qualy/plugin-assessment-formula/plugin'
import {
  AssistCandidateChanged,
  AssistCandidateNotAdoptable,
  AssistCandidateNotFound,
  AssistFormulaContractInvalid,
  AssistFormulaDraftMoved,
  AssistFormulaInputInvalid,
  AssistFormulaRoundNotAdoptable,
  AssistFormulaRoundNotFound,
  AssistInputInvalid,
  AssistRunNotFound,
  AssistUnavailable,
} from './errors.ts'
import { ItemProposal } from './proposal.ts'
import { ExcludedRule, PendingItem, SuggestedCase } from './formula-candidate.ts'
import { ContractProposal, ContractSpec } from './formula-proposal.ts'

// Proposed questions and formula candidates, as definitions only. Paths are
// frozen.
//
// Every question endpoint answers to the batch's administration, every
// formula endpoint to the formula's author, asked again on each call.
// Starting a run returns at once; the run is read back until it ends.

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

const formulaRunView = Schema.Struct({
  id: Schema.String,
  functionId: Schema.String,
  status: Schema.Literals(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  mode: Schema.Literals(['review', 'revise', 'propose', 'generate']),
  createdAt: Schema.String,
  finishedAt: Schema.NullOr(Schema.String),
  errorCode: Schema.NullOr(Schema.String),
  baseDraftRevision: Schema.Number,
  steps: Schema.Array(Schema.Struct({ code: Schema.String, at: Schema.String })),
})

const caseResult = Schema.Struct({
  passed: Schema.optional(Schema.Boolean),
  expected: Schema.optional(Schema.String),
  actual: Schema.optional(Schema.String),
  problems: Schema.optional(Schema.Unknown),
  refusal: Schema.optional(Schema.String),
  defect: Schema.optional(Schema.String),
})

const expectedCase = Schema.Struct({
  name: Schema.String,
  input: Schema.Record(Schema.String, Schema.Unknown),
  expected: Schema.String,
})

/** what a round established; the feedback is the structured record a repair was told */
const roundVerdict = Schema.Struct({
  compiled: Schema.Boolean,
  contractKept: Schema.Boolean,
  regressionPassed: Schema.Boolean,
  confirmedPassed: Schema.Number,
  confirmedCount: Schema.Number,
  suggestedRun: Schema.Number,
  suggestedPassed: Schema.Number,
  feedback: Schema.optional(Schema.Unknown),
  results: Schema.Array(caseResult),
})

const formulaRoundView = Schema.Struct({
  id: Schema.String,
  generation: Schema.Number,
  source: Schema.String,
  verdict: Schema.NullOr(roundVerdict),
  evaluationError: Schema.NullOr(Schema.String),
  excluded: Schema.Array(ExcludedRule),
  pending: Schema.Array(PendingItem),
  suggestedCases: Schema.Array(SuggestedCase),
  omittedSuggestions: Schema.Array(Schema.Struct({ name: Schema.String, reason: Schema.String })),
  adoptable: Schema.Boolean,
  adoption: Schema.NullOr(
    Schema.Struct({ draftRevision: Schema.Number, adoptedAt: Schema.String }),
  ),
})

const formulaAvailability = Schema.Union([
  Schema.Struct({ state: Schema.Literal('ready') }),
  Schema.Struct({
    state: Schema.Literals(['tenant-disabled', 'needs-confirmation', 'unconfigured']),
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
  .add(
    HttpApiEndpoint.get(
      'listFormulaCandidates',
      '/assist/formula-functions/:functionId/candidates',
      {
        params: Schema.Struct({ functionId: uuidInput }),
        query: Schema.Struct(pageQuery),
        success: Schema.Struct({
          availability: formulaAvailability,
          items: Schema.Array(formulaRunView),
          nextCursor: Schema.NullOr(Schema.String),
        }),
        error: [FormulaFunctionNotFound, AccessDenied, BadRequest],
      },
    ).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post(
      'startFormulaCandidate',
      '/assist/formula-functions/:functionId/candidates',
      {
        params: Schema.Struct({ functionId: uuidInput }),
        payload: Schema.Union([
          Schema.Struct({
            mode: Schema.Literals(['review', 'revise', 'propose']),
            instruction: Schema.optional(Schema.String.check(Schema.isMaxLength(4_000))),
            rule: Schema.optional(Schema.String.check(Schema.isMaxLength(40_000))),
          }),
          Schema.Struct({
            mode: Schema.Literal('generate'),
            instruction: Schema.optional(Schema.String.check(Schema.isMaxLength(4_000))),
            rule: Schema.optional(Schema.String.check(Schema.isMaxLength(40_000))),
            contract: ContractSpec,
            cases: Schema.Array(SuggestedCase).check(Schema.isMaxLength(50)),
          }),
        ]),
        success: formulaRunView,
        error: [
          FormulaFunctionNotFound,
          AccessDenied,
          AssistUnavailable,
          AssistFormulaInputInvalid,
          AssistFormulaContractInvalid,
          FormulaAuthoringBusy,
          FormulaCompileUnavailable,
          BadRequest,
        ],
      },
    ).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getFormulaCandidate', '/assist/formula-candidates/:runId', {
      params: Schema.Struct({ runId: uuidInput }),
      success: Schema.Struct({
        run: formulaRunView,
        request: Schema.Struct({
          instruction: Schema.NullOr(Schema.String),
          rule: Schema.NullOr(Schema.String),
          baseSource: Schema.String,
          confirmed: Schema.Array(expectedCase),
        }),
        rounds: Schema.Array(formulaRoundView),
        proposal: Schema.NullOr(ContractProposal),
      }),
      error: [AssistRunNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('adoptFormulaRound', '/assist/formula-rounds/:roundId/adopt', {
      params: Schema.Struct({ roundId: uuidInput }),
      payload: Schema.Struct({ idempotencyKey: uuidInput }),
      success: Schema.Struct({ draftRevision: Schema.Number }),
      error: [
        AssistFormulaRoundNotFound,
        AssistFormulaRoundNotAdoptable,
        AssistFormulaDraftMoved,
        AccessDenied,
        FormulaSourceTooLarge,
        FormulaTestsTooLarge,
        FormulaDetailsConflict,
        FormulaAuthoringBusy,
        BadRequest,
      ],
    }).middleware(Authenticated),
  )
