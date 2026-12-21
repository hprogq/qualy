import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { BadRequest, pageQuery, uuidInput } from '@qualy/api-kit/schema'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import { createItemPayload, itemView } from '@qualy/plugin-assessment/api'
import { BatchNotFound, BatchReadOnly, ItemConfigInvalid } from '@qualy/plugin-assessment/errors'
import {
  FormulaAuthoringBusy,
  FormulaCompileUnavailable,
  FormulaFunctionNotFound,
} from '@qualy/plugin-assessment-formula/plugin'
import {
  AssistCandidateAlreadyAdopted,
  AssistCandidateChanged,
  AssistCandidateNotAdoptable,
  AssistCandidateNotFound,
  AssistFormulaInputInvalid,
  AssistFormulaRoundNotFound,
  AssistIdempotencyKeyReused,
  AssistInputInvalid,
  AssistRunNotFound,
  AssistUnavailable,
} from './errors.ts'
import { ConfirmedItemSummary, ItemProposal, PolicyDecision, PolicyQuestion } from './proposal.ts'
import { ExcludedRule, PendingItem } from './formula-candidate.ts'
import { MAX_REPLIES, REPLY_MOST } from './formula-limits.ts'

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
  'editor-required',
])

const adoptionItemState = Schema.Literals(['openable', 'deleted', 'unavailable'])

const candidateView = Schema.Struct({
  id: Schema.String,
  revision: Schema.Number,
  author: Schema.Literals(['model', 'person']),
  proposal: ItemProposal,
  scoreGroupId: Schema.NullOr(Schema.String),
  policyItemId: Schema.NullOr(Schema.String),
  level: Schema.Literals(['blocked', 'check-failed', 'needs-review', 'adoptable', 'adopted']),
  blockers: Schema.Array(blocker),
  policyQuestions: Schema.Array(PolicyQuestion),
  issues: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
  adoption: Schema.NullOr(
    Schema.Struct({
      itemId: Schema.String,
      itemRevisionId: Schema.NullOr(Schema.String),
      baseRevision: Schema.NullOr(Schema.Number),
      revision: Schema.Number,
      adoptedAt: Schema.String,
      itemState: adoptionItemState,
      confirmed: Schema.NullOr(ConfirmedItemSummary),
    }),
  ),
})

const createdMetaView = Schema.Struct({
  title: Schema.String,
  scoreGroupId: Schema.String,
  maxEntries: Schema.NullOr(Schema.Number),
  itemType: Schema.String,
})

const itemProvenanceView = Schema.Struct({
  runId: Schema.String,
  candidateId: Schema.String,
  baseRevision: Schema.NullOr(Schema.Number),
  adoptedRevision: Schema.Number,
  itemRevisionId: Schema.NullOr(Schema.String),
  adoptedAt: Schema.String,
  createdMeta: Schema.NullOr(createdMetaView),
  modelProposal: ItemProposal,
  /** exact creation-time human confirmation summary; null when unavailable on legacy records */
  confirmed: Schema.NullOr(ConfirmedItemSummary),
  policyDecisions: Schema.Array(PolicyDecision),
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
  /** the exchange it goes on: the id of the run that began it */
  conversation: Schema.String,
  status: Schema.Literals(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  intent: Schema.Literals(['check', 'change', 'create']),
  instruction: Schema.NullOr(Schema.String),
  from: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  finishedAt: Schema.NullOr(Schema.String),
  errorCode: Schema.NullOr(Schema.String),
  steps: Schema.Array(Schema.Struct({ code: Schema.String, at: Schema.String })),
})

const Json = Schema.Record(Schema.String, Schema.Unknown)

/** a case's result as the formula plugin's evaluator reports it */
const caseResult = Schema.Struct({
  passed: Schema.optional(Schema.Boolean),
  expected: Schema.optional(Schema.String),
  actual: Schema.optional(Schema.String),
  problems: Schema.optional(Schema.Unknown),
  refusal: Schema.optional(Schema.String),
  defect: Schema.optional(Schema.String),
})

const workCase = Schema.Struct({
  name: Schema.String,
  input: Json,
  expected: Schema.NullOr(Schema.String),
  origin: Schema.Literals(['author', 'model']),
  fits: Schema.optional(Schema.Boolean),
})

const candidateCase = Schema.Struct({
  ...workCase.fields,
  from: Schema.NullOr(Schema.Number),
  change: Schema.Literals(['keep', 'migrate', 'adjust', 'new']),
  reason: Schema.NullOr(Schema.String),
  problem: Schema.NullOr(Schema.String),
  result: Schema.NullOr(caseResult),
})

const changedFields = Schema.Array(
  Schema.Struct({ field: Schema.String, before: Schema.Unknown, after: Schema.Unknown }),
)

/** what changed in the contract, as the program read it off the two compiled ones */
const contractChange = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(['parameter-added', 'parameter-removed']),
    parameter: Schema.String,
    title: Schema.NullOr(Schema.String),
    titles: Schema.Record(Schema.String, Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal('parameter-changed'),
    parameter: Schema.String,
    title: Schema.NullOr(Schema.String),
    titles: Schema.Record(Schema.String, Schema.String),
    fields: changedFields,
  }),
  Schema.Struct({ kind: Schema.Literal('order-changed') }),
  Schema.Struct({ kind: Schema.Literal('output-changed'), fields: changedFields }),
])

const refusal = Schema.Union([
  Schema.Struct({
    tag: Schema.Literal('ASSESSMENT_FORMULA_TYPECHECK_FAILED'),
    diagnostics: Schema.Array(
      Schema.Struct({
        line: Schema.Number,
        column: Schema.Number,
        code: Schema.String,
        message: Schema.String,
      }),
    ),
  }),
  Schema.Struct({
    tag: Schema.Literal('ASSESSMENT_FORMULA_SOURCE_REFUSED'),
    reason: Schema.String,
    specifier: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    tag: Schema.Literal('ASSESSMENT_FORMULA_CONTRACT_INVALID'),
    issues: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
  }),
  Schema.Struct({
    tag: Schema.Literal('ASSESSMENT_FORMULA_EXECUTION_LIMIT_EXCEEDED'),
    phase: Schema.String,
  }),
  Schema.Struct({
    tag: Schema.Literals([
      'ASSESSMENT_FORMULA_BUNDLE_FAILED',
      'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE',
    ]),
  }),
])

const named = Schema.Struct({ name: Schema.String, expected: Schema.String, got: Schema.String })

const editVerdict = Schema.Struct({
  compiled: Schema.Boolean,
  /** null: there was no contract to hold it to */
  contractKept: Schema.NullOr(Schema.Boolean),
  changed: Schema.Boolean,
  examplesChanged: Schema.optional(Schema.Boolean),
  inputChecks: Schema.optional(
    Schema.Array(
      Schema.Struct({
        parameter: Schema.String,
        value: Schema.String,
        valid: Schema.Boolean,
        accepted: Schema.NullOr(Schema.Boolean),
        display: Schema.optional(
          Schema.Record(
            Schema.String,
            Schema.Struct({ name: Schema.String, value: Schema.String }),
          ),
        ),
        passed: Schema.Boolean,
      }),
    ),
  ),
  authorFailures: Schema.Array(named),
  invalidCases: Schema.Array(Schema.Struct({ name: Schema.String, problem: Schema.String })),
  modelDisagreements: Schema.Array(named),
  /** a check's: the author's cases it still gets wrong while proposing another expectation */
  disputed: Schema.optional(Schema.Array(named)),
  unfitCases: Schema.Array(Schema.String),
  forAuthor: Schema.Number,
  ready: Schema.Boolean,
})

/** an example as its author settled it earlier in the exchange */
const settledExample = Schema.Struct({
  name: Schema.optional(Schema.String),
  input: Json,
  expected: Schema.String,
})

/** what a candidate would have become of one of the editor's examples, as the formula's editor reviews it */
const exampleProposal = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('change'),
    index: Schema.Number,
    input: Schema.optional(Json),
    expected: Schema.optional(Schema.String),
    reason: Schema.NullOr(Schema.String),
    settled: Schema.optional(Schema.Boolean),
    was: Schema.optional(settledExample),
  }),
  Schema.Struct({
    kind: Schema.Literal('remove'),
    index: Schema.Number,
    reason: Schema.NullOr(Schema.String),
    settled: Schema.optional(Schema.Boolean),
    was: Schema.optional(settledExample),
  }),
  Schema.Struct({
    kind: Schema.Literal('add'),
    name: Schema.String,
    input: Json,
    expected: Schema.String,
    reason: Schema.NullOr(Schema.String),
    settled: Schema.optional(Schema.Boolean),
    was: Schema.optional(settledExample),
    addedFrom: Schema.optional(Schema.Number),
  }),
])

const formulaRoundView = Schema.Struct({
  id: Schema.String,
  generation: Schema.Number,
  source: Schema.String,
  summary: Schema.NullOr(Schema.String),
  stage: Schema.Literals(['refused', 'compiled', 'unavailable', 'legacy']),
  refusal: Schema.NullOr(refusal),
  contractChanges: Schema.Array(contractChange),
  cases: Schema.Array(candidateCase),
  removed: Schema.Array(
    Schema.Struct({ from: Schema.Number, name: Schema.String, reason: Schema.String }),
  ),
  verdict: Schema.NullOr(editVerdict),
  problems: Schema.Array(Schema.Unknown),
  pending: Schema.Array(
    Schema.Struct({ ...PendingItem.fields, options: Schema.Array(Schema.String) }),
  ),
  excluded: Schema.Array(ExcludedRule),
  evaluationError: Schema.NullOr(Schema.String),
  examples: Schema.NullOr(Schema.Array(exampleProposal)),
  /** null where it did not compile, or there was nothing to hold its contract to */
  contractKept: Schema.NullOr(Schema.Boolean),
  /** what its contract was held to: the source it was made from, or the newest publication */
  contractBasis: Schema.NullOr(Schema.Literals(['source', 'published'])),
  /** what the request asked for, as the model read it; null for a round kept before it said */
  asked: Schema.NullOr(Schema.Literals(['rule', 'examples', 'question'])),
  /** cases the model added past what one evaluation runs, by name */
  dropped: Schema.Array(Schema.String),
})

const editorTest = Schema.Struct({
  name: Schema.String.check(Schema.isMaxLength(200)),
  input: Json,
  expected: Schema.String.check(Schema.isMaxLength(63)),
})

/** one example of a candidate, as its author settled it in the formula's editor */
const reviewedExample = Schema.Struct({
  ...editorTest.fields,
  /** which of the editor's examples it is, or null for one the candidate adds */
  index: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  settled: Schema.Boolean,
  declined: Schema.optional(Schema.Boolean),
  addedFrom: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
})

const formulaAvailability = Schema.Union([
  Schema.Struct({ state: Schema.Literal('ready') }),
  Schema.Struct({
    state: Schema.Literals(['tenant-disabled', 'needs-confirmation', 'unconfigured']),
  }),
])

/** what the author said of one question a candidate left them */
const reply = Schema.Struct({
  question: Schema.String,
  about: Schema.String,
  detail: Schema.String,
  /** one of the other handlings it offered */
  choice: Schema.NullOr(Schema.String),
  /** the handling may stand */
  kept: Schema.Boolean,
  note: Schema.String,
})

/** what starting a formula run asks for */
export const formulaStartPayload = Schema.Struct({
  intent: Schema.Literals(['check', 'change', 'create']),
  instruction: Schema.optional(Schema.String.check(Schema.isMaxLength(4_000))),
  rule: Schema.optional(Schema.String.check(Schema.isMaxLength(40_000))),
  /** the questions of the exchange the author answers, each by the round that asked it and its place there */
  replies: Schema.optional(
    Schema.Array(
      Schema.Struct({
        question: Schema.String.check(Schema.isMaxLength(64)),
        choice: Schema.optional(Schema.String.check(Schema.isMaxLength(300))),
        keep: Schema.optional(Schema.Boolean),
        note: Schema.optional(Schema.String.check(Schema.isMaxLength(REPLY_MOST))),
      }),
    ).check(Schema.isMaxLength(MAX_REPLIES)),
  ),
  /** the exchange a request from the editor goes on, where it goes on one */
  conversation: Schema.optional(uuidInput),
  base: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal('editor'),
      source: Schema.String.check(Schema.isMaxLength(300_000)),
      tests: Schema.Array(editorTest).check(Schema.isMaxLength(50)),
      draftRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    }),
    Schema.Struct({
      kind: Schema.Literal('round'),
      roundId: uuidInput,
      // The candidate's examples as its author settled them. A few more than
      // a formula holds are let through, so that too many is answered as
      // such rather than as a malformed request.
      examples: Schema.optional(Schema.Array(reviewedExample).check(Schema.isMaxLength(70))),
    }),
  ]),
})

/** a formula run read back: what it was asked, and its rounds */
export const formulaCandidateDetail = Schema.Struct({
  run: formulaRunView,
  request: Schema.Struct({
    intent: Schema.Literals(['check', 'change', 'create']),
    instruction: Schema.NullOr(Schema.String),
    rule: Schema.NullOr(Schema.String),
    replies: Schema.Array(reply),
    source: Schema.String,
    cases: Schema.Array(workCase),
    before: Schema.Array(Schema.NullOr(caseResult)),
    editorBase: Schema.NullOr(
      Schema.Struct({
        source: Schema.String,
        tests: Schema.Array(
          Schema.Struct({ name: Schema.String, input: Json, expected: Schema.String }),
        ),
        draftRevision: Schema.Number,
      }),
    ),
  }),
  rounds: Schema.Array(formulaRoundView),
})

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
    HttpApiEndpoint.get('getItemCandidate', '/assist/item-candidates/:candidateId', {
      params: Schema.Struct({ candidateId: uuidInput }),
      success: Schema.Struct({
        run: runView,
        candidate: candidateView,
        options: Schema.Struct({
          groups: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
          policySources: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String })),
        }),
      }),
      error: [AssistCandidateNotFound, BatchNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getItemProvenance', '/assist/batches/:batchId/items/:itemId/provenance', {
      params: Schema.Struct({ batchId: uuidInput, itemId: uuidInput }),
      success: Schema.Struct({ provenance: Schema.NullOr(itemProvenanceView) }),
      error: [BatchNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('adoptItemCandidate', '/assist/item-candidates/:candidateId/adopt', {
      params: Schema.Struct({ candidateId: uuidInput }),
      payload: Schema.Struct({
        revision: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
        idempotencyKey: uuidInput,
        item: Schema.optional(createItemPayload),
        policyDecisions: Schema.optional(
          Schema.Array(PolicyDecision).check(Schema.isMaxLength(20)),
        ),
      }),
      success: Schema.Struct({
        itemId: Schema.String,
        itemRevisionId: Schema.NullOr(Schema.String),
        itemState: adoptionItemState,
        item: Schema.NullOr(itemView),
      }),
      error: [
        AssistCandidateNotFound,
        AssistCandidateChanged,
        AssistCandidateNotAdoptable,
        AssistCandidateAlreadyAdopted,
        AssistIdempotencyKeyReused,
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
        payload: formulaStartPayload,
        success: formulaRunView,
        error: [
          FormulaFunctionNotFound,
          AccessDenied,
          AssistUnavailable,
          AssistFormulaInputInvalid,
          AssistFormulaRoundNotFound,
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
      success: formulaCandidateDetail,
      error: [AssistRunNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get(
      'listFormulaConversations',
      '/assist/formula-functions/:functionId/conversations',
      {
        params: Schema.Struct({ functionId: uuidInput }),
        query: Schema.Struct(pageQuery),
        success: Schema.Struct({
          availability: formulaAvailability,
          items: Schema.Array(
            Schema.Struct({
              id: Schema.String,
              lastAt: Schema.String,
              runs: Schema.Number,
              first: formulaRunView,
              latest: formulaRunView,
            }),
          ),
          nextCursor: Schema.NullOr(Schema.String),
        }),
        error: [FormulaFunctionNotFound, AccessDenied, BadRequest],
      },
    ).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getFormulaConversation', '/assist/formula-conversations/:conversationId', {
      params: Schema.Struct({ conversationId: uuidInput }),
      success: Schema.Struct({ runs: Schema.Array(formulaCandidateDetail) }),
      error: [AssistRunNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
