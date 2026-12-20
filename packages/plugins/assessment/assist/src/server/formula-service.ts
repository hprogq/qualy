import { createHash } from 'node:crypto'
import { Clock, Context, Data, Duration, Effect, Queue, Schema } from 'effect'
import { QueryFailed, transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { Llm } from '@qualy/plugin-llm/server'
import {
  FormulaCandidates,
  MAX_EVALUATION_CASES,
  type FormulaAuthoringBusy,
  type FormulaCompileUnavailable,
  type FormulaDetailsConflict,
  type FormulaFunctionNotFound,
  type FormulaSourceTooLarge,
  type FormulaTestsTooLarge,
  type SavedDraft,
} from '@qualy/plugin-assessment-formula/plugin'
import { canonicalizeValues } from '@qualy/value-schema/values'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize, type BadRequest } from '@qualy/api-kit/schema'
import {
  AssistFormulaContractInvalid,
  AssistFormulaDraftMoved,
  AssistFormulaInputInvalid,
  AssistFormulaRoundNotAdoptable,
  AssistFormulaRoundNotFound,
  AssistRunNotFound,
  AssistUnavailable,
} from '../errors.ts'
import {
  FORMULA_PROMPT_VERSION,
  FormulaAnswer,
  caseInputOf,
  firstPrompt,
  fixedContractOf,
  repairPrompt,
  schemasOf,
  sourceOf,
  type ContractParameter,
  type ExpectedCase,
  type FixedContract,
  type FormulaTask,
  type PendingItem,
  type RoundVerdict,
  type SuggestedCase,
} from '../formula-candidate.ts'
import { assembleSource, contractSource } from '../formula-contract.ts'
import {
  ContractProposal,
  PROPOSAL_PROMPT_VERSION,
  contractOfSpec,
  parametersOfSpec,
  proposalPrompt,
  type ContractSpec,
} from '../formula-proposal.ts'
import { FORMULA_CANDIDATE } from '../purposes.ts'
import { STOP, nextRequest, tryRound, type EndReason, type Round } from './formula-flow.ts'
import {
  addStep,
  countSteps,
  finishRun,
  formulaAdoptionByKey,
  formulaProposalOf,
  formulaRoundsOf,
  holdRun,
  inputOf,
  insertFormulaAdoption,
  insertFormulaProposal,
  insertFormulaRound,
  insertInput,
  insertRun,
  renewLease,
  runOf,
  runsOf,
  stepsOf,
  type FormulaRoundRow,
  type RunRow,
} from './db.ts'

// A scoring formula reviewed, changed or repaired for its author, from the
// request to the draft it may become.
//
// A request reads the author's saved draft through the formula plugin's own
// face, and fixes what the run works from: the source, the tests saved with
// it as the confirmed cases, and the contract - the draft's own when it
// compiles, the newest published version's when it does not. The program
// writes that contract into every candidate; the model writes the rest. A
// worker then takes the run under a lease it keeps renewing, and works in
// rounds: ask, try through FormulaCandidates, keep the round, and decide -
// with assist's shared steps - whether to ask again. What a round is never
// becomes anything by itself: its author adopts one, and that saves it as
// the draft over the revision the run read, refused when the draft moved
// on since. Publishing stays the author's, in the editor.
//
// Everything here belongs to one person. A run is seen, listed and adopted
// only by whoever started it, and only while they may still author that
// formula; somebody else's rights over a batch or a unit reach none of it.

/** how many answers one run may ask the model for, across every worker that holds it */
export const FORMULA_MAX_GENERATIONS = 3
/** how long a run stays out of everybody else's hands; renewed while worked */
export const FORMULA_LEASE_MS = 5 * 60_000
/** how often the lease is renewed: well inside it */
const RENEW_EVERY_MS = FORMULA_LEASE_MS / 3
export const FORMULA_RUN_BUDGET_MICROS = 2_000_000n
const RETENTION_DAYS = 30
const DAY = 86_400_000
export const INSTRUCTION_MOST = 2_000
export const RULE_MOST = 20_000
const PAGE_QUERY = 'assist-formula-runs'

/** what a run that writes sources works from, kept as its temporary input */
const FormulaRequest = Schema.Struct({
  mode: Schema.Literals(['review', 'revise', 'generate']),
  instruction: Schema.NullOr(Schema.String),
  rule: Schema.NullOr(Schema.String),
  baseSource: Schema.String,
  contractSource: Schema.String,
  fixed: Schema.Struct({ contractSha256: Schema.String, schemas: Schema.String }),
  /** the contract's input schema, which says when two inputs are the same */
  inputSchema: Schema.Record(Schema.String, Schema.Unknown),
  parameters: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      kind: Schema.Literals(['choice', 'integer', 'decimal', 'boolean', 'text', 'date']),
      meaning: Schema.String,
    }),
  ),
  confirmed: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      input: Schema.Record(Schema.String, Schema.Unknown),
      expected: Schema.String,
    }),
  ),
})
type FormulaRequest = typeof FormulaRequest.Type

/** what a run that proposes a new formula's contract works from */
const ProposalRequest = Schema.Struct({
  mode: Schema.Literal('propose'),
  rule: Schema.String,
  instruction: Schema.NullOr(Schema.String),
  baseSource: Schema.String,
})
type ProposalRequest = typeof ProposalRequest.Type

const StoredRequest = Schema.Union([FormulaRequest, ProposalRequest])
type StoredRequest = typeof StoredRequest.Type

export type FormulaMode = StoredRequest['mode']

export interface FormulaRunView {
  readonly id: string
  readonly functionId: string
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  readonly mode: FormulaMode
  readonly createdAt: string
  readonly finishedAt: string | null
  readonly errorCode: string | null
  readonly baseDraftRevision: number
  readonly steps: readonly { readonly code: string; readonly at: string }[]
}

export interface FormulaRoundView {
  readonly id: string
  readonly generation: number
  readonly source: string
  /** null when the infrastructure could not try it */
  readonly verdict: RoundVerdict | null
  readonly evaluationError: string | null
  readonly excluded: FormulaAnswer['excluded']
  readonly pending: readonly PendingItem[]
  readonly suggestedCases: FormulaAnswer['suggestedCases']
  /** suggestions not run, and why; the others' results follow the confirmed cases', in order */
  readonly omittedSuggestions: readonly { readonly name: string; readonly reason: string }[]
  readonly adoptable: boolean
  readonly adoption: { readonly draftRevision: number; readonly adoptedAt: string } | null
}

export interface FormulaRunDetail {
  readonly run: FormulaRunView
  readonly request: {
    readonly instruction: string | null
    readonly rule: string | null
    readonly baseSource: string
    readonly confirmed: readonly ExpectedCase[]
  }
  readonly rounds: readonly FormulaRoundView[]
  /** what the model proposed, for a run that was asked for a new formula's contract */
  readonly proposal: ContractProposal | null
}

export type FormulaAvailability =
  | { readonly state: 'ready' }
  | { readonly state: 'tenant-disabled' | 'needs-confirmation' | 'unconfigured' }

export type FormulaStart =
  | {
      readonly mode: 'review' | 'revise' | 'propose'
      readonly instruction?: string | undefined
      readonly rule?: string | undefined
    }
  | {
      readonly mode: 'generate'
      readonly instruction?: string | undefined
      readonly rule?: string | undefined
      /** the parameters and output a person settled */
      readonly contract: ContractSpec
      /** the cases they confirmed, written as text, as suggested cases are */
      readonly cases: readonly SuggestedCase[]
    }

export class FormulaAssistService extends Context.Service<
  FormulaAssistService,
  {
    readonly overview: (
      as: Principal,
      functionId: string,
      page: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    ) => Effect.Effect<
      {
        readonly availability: FormulaAvailability
        readonly items: readonly FormulaRunView[]
        readonly nextCursor: string | null
      },
      AccessDenied | FormulaFunctionNotFound | BadRequest
    >
    readonly start: (
      as: Principal,
      functionId: string,
      request: FormulaStart,
    ) => Effect.Effect<
      FormulaRunView,
      | AccessDenied
      | FormulaFunctionNotFound
      | AssistUnavailable
      | AssistFormulaInputInvalid
      | AssistFormulaContractInvalid
      | FormulaAuthoringBusy
      | FormulaCompileUnavailable
    >
    readonly run: (
      as: Principal,
      runId: string,
    ) => Effect.Effect<FormulaRunDetail, AssistRunNotFound | AccessDenied>
    readonly adopt: (
      as: Principal,
      roundId: string,
      input: { readonly idempotencyKey: string },
    ) => Effect.Effect<
      { readonly draftRevision: number },
      | AssistFormulaRoundNotFound
      | AssistFormulaRoundNotAdoptable
      | AssistFormulaDraftMoved
      | AccessDenied
      | FormulaSourceTooLarge
      | FormulaTestsTooLarge
      | FormulaDetailsConflict
      | FormulaAuthoringBusy
    >
  }
>()('@qualy/plugin-assessment-assist/FormulaAssistService') {}

/** how a model call can fail, as the gateway declares it */
type LlmFailure = Effect.Error<ReturnType<Llm['Service']['generateObject']>>

/** the lease was taken over or the run ended meanwhile: the worker lets it go */
class LeaseLost extends Data.TaggedError('LeaseLost')<{}> {}

const iso = (at: Date) => at.toISOString()

const decodeRequest = Schema.decodeUnknownSync(Schema.fromJsonString(StoredRequest))
const encodeRequest = Schema.encodeSync(Schema.fromJsonString(StoredRequest))
const decodeProposal = Schema.decodeUnknownSync(ContractProposal)
const decodeAnswer = Schema.decodeUnknownSync(FormulaAnswer)

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** what one parameter is, read off its schema as the profile writes it */
const kindOf = (schema: Readonly<Record<string, unknown>>): ContractParameter['kind'] =>
  schema['type'] === 'integer'
    ? 'integer'
    : schema['type'] === 'boolean'
      ? 'boolean'
      : schema['format'] === 'qualy-decimal'
        ? 'decimal'
        : schema['format'] === 'date'
          ? 'date'
          : Array.isArray(schema['enum'])
            ? 'choice'
            : 'text'

/** the contract's parameters as a prompt names them: their kind and their words */
const parametersOf = (input: Readonly<Record<string, unknown>>): ContractParameter[] => {
  const properties = (input['properties'] ?? {}) as Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >
  const order = (input['x-qualy-order'] as readonly string[] | undefined) ?? Object.keys(properties)
  return order.flatMap((name) => {
    const schema = properties[name]
    if (schema === undefined) return []
    const words = [schema['title'], schema['description']].filter(
      (one): one is string => typeof one === 'string' && one.trim() !== '',
    )
    return [{ name, kind: kindOf(schema), meaning: words.length === 0 ? name : words.join('：') }]
  })
}

const NO_RULE = '（未提供规则原文，以现有源码和确认用例为准。）'
const REVIEW_SCOPE = '复核这份公式：保持它现有的计算范围，修正与规则或确认用例不符的地方。'
const GENERATE_SCOPE = '按规则原文计算一条已经认定的申报的得分。'

const taskOf = (request: FormulaRequest): FormulaTask => ({
  rule: request.rule ?? NO_RULE,
  scope:
    request.mode === 'generate'
      ? (request.instruction ?? GENERATE_SCOPE)
      : request.instruction === null
        ? REVIEW_SCOPE
        : `按管理员的要求修改这份公式：${request.instruction}`,
  contractSource: request.contractSource,
  parameters: request.parameters,
})

const keyOfFor = (request: FormulaRequest) => {
  const properties = (request.inputSchema['properties'] ?? {}) as Parameters<
    typeof canonicalizeValues
  >[0]
  return (input: Readonly<Record<string, unknown>>) =>
    JSON.stringify(
      Object.entries(canonicalizeValues(properties, input)).sort(([a], [b]) => (a < b ? -1 : 1)),
    )
}

/** a principal for work done on somebody's behalf after their request returned */
const onBehalfOf = (run: RunRow): Principal => ({
  tenantId: run.tenantId,
  userId: run.createdByUserId,
  sessionId: 'assist-worker',
})

const runView = (
  row: RunRow,
  mode: FormulaMode,
  steps: readonly { code: string; at: unknown }[],
): FormulaRunView => ({
  id: row.id,
  functionId: row.functionId!,
  status: row.status as FormulaRunView['status'],
  mode,
  createdAt: iso(row.createdAt),
  finishedAt: row.finishedAt === null ? null : iso(row.finishedAt),
  errorCode: row.errorCode,
  baseDraftRevision: row.baseDraftRevision!,
  steps: steps.map((step) => ({ code: step.code, at: iso(new Date(step.at as Date)) })),
})

/** a stored round, as a worker holds it between generations */
const roundOf = (row: FormulaRoundRow): Round => ({
  source: row.source,
  verdict: row.verdict as RoundVerdict | null,
  evaluationError: row.evaluationError,
  retries: 0,
  omittedSuggestions: [],
})

const adoptable = (verdict: RoundVerdict | null) =>
  verdict !== null && verdict.compiled && verdict.contractKept

const roundView = (row: FormulaRoundRow): FormulaRoundView => {
  const answer = decodeAnswer(row.answer)
  const verdict = row.verdict as RoundVerdict | null
  return {
    id: row.id,
    generation: row.generation,
    source: row.source,
    verdict,
    evaluationError: row.evaluationError,
    excluded: answer.excluded,
    pending: answer.pending,
    suggestedCases: answer.suggestedCases,
    omittedSuggestions:
      (row.verdict?.['omittedSuggestions'] as FormulaRoundView['omittedSuggestions'] | undefined) ??
      [],
    adoptable: adoptable(verdict),
    adoption:
      row.adoption === null
        ? null
        : { draftRevision: row.adoption.draftRevision, adoptedAt: iso(row.adoption.adoptedAt) },
  }
}

export const makeFormulaWork = Effect.fn('FormulaAssist.make')(function* (
  /** what a request puts the worker to work with */
  wake: Queue.Queue<void>,
) {
  const withDb = yield* withDatabase
  const llm = yield* Llm
  const candidates = yield* FormulaCandidates

  /** one round, tried by the formula plugin this service was built with */
  const tried = (input: Parameters<typeof tryRound>[0]) =>
    tryRound(input).pipe(Effect.provideService(FormulaCandidates, candidates))

  // a database that cannot answer is not a refusal anybody decided
  const usable = <A, E, R>(effect: Effect.Effect<A, E | QueryFailed, R | Orm>) =>
    Effect.catchIf(
      withDb(effect),
      (error): error is QueryFailed => error instanceof QueryFailed,
      Effect.die,
    )

  const availabilityOf = (tenantId: string) =>
    withDb(llm.availability({ tenantId, purpose: FORMULA_CANDIDATE, dataClass: 'tenant_content' }))

  /** the run, if `as` started it, may still author its formula, and it is visible now */
  const ownRun = (as: Principal, runId: string) =>
    Effect.gen(function* () {
      const row = yield* usable(runOf(as.tenantId, runId))
      if (
        row === undefined ||
        row.purpose !== FORMULA_CANDIDATE ||
        row.functionId === null ||
        row.createdByUserId !== as.userId
      ) {
        return yield* new AssistRunNotFound()
      }
      // the formula is still theirs to author; anybody else reads it as absent
      yield* candidates
        .readDraft(row.functionId, as)
        .pipe(
          Effect.catchTag('ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND', () =>
            Effect.fail(new AssistRunNotFound()),
          ),
        )
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready' || now.generation !== row.llmGeneration) {
        return yield* new AssistRunNotFound()
      }
      return row
    })

  const requestOf = (runId: string) =>
    Effect.map(usable(inputOf(runId)), (input) =>
      input?.kind === 'formula' && input.text != null ? decodeRequest(input.text) : undefined,
    )

  // --- requests ---

  const overview: FormulaAssistService['Service']['overview'] = (as, functionId, page) =>
    Effect.gen(function* () {
      yield* candidates.readDraft(functionId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') {
        return { availability: { state: now.state }, items: [], nextCursor: null }
      }
      const size = pageSize(page.limit, 20)
      const after = readQueryCursor(page.cursor, PAGE_QUERY, ['timestamp', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const rows = yield* usable(
        runsOf({
          tenantId: as.tenantId,
          scope: { functionId, createdByUserId: as.userId },
          generation: now.generation,
          after: after as readonly [string, string] | undefined,
          limit: size,
        }),
      )
      const kept = rows.slice(0, size)
      const steps = yield* usable(stepsOf(kept.map((row) => row.id)))
      const views: FormulaRunView[] = []
      for (const row of kept) {
        const request = yield* requestOf(row.id)
        views.push(
          runView(
            row,
            request?.mode ?? 'review',
            steps.filter((step) => step.runId === row.id),
          ),
        )
      }
      const last = views.at(-1)
      return {
        availability: { state: 'ready' },
        items: views,
        nextCursor:
          rows.length > size && last !== undefined
            ? encodeQueryCursor(PAGE_QUERY, [last.createdAt, last.id])
            : null,
      }
    })

  /** the contract a run fixes: the draft's own when it compiles, else the newest version's */
  const contractOf = (draft: SavedDraft, as: Principal) =>
    Effect.gen(function* () {
      const compiled = yield* Effect.result(candidates.evaluate(draft.draftSourceTs, [], as))
      if (compiled._tag === 'Success') {
        return {
          fixed: fixedContractOf(compiled.success),
          input: compiled.success.inputSchema,
          output: compiled.success.outputSchema,
        }
      }
      const failure = compiled.failure
      // the compiler not answering now is not the draft's fault
      if (
        failure._tag === 'ASSESSMENT_FORMULA_AUTHORING_BUSY' ||
        failure._tag === 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE' ||
        failure._tag === 'ACCESS_DENIED'
      ) {
        return yield* Effect.fail(failure)
      }
      const latest = draft.latestVersion
      if (latest === null) return yield* new AssistFormulaInputInvalid({ reason: 'no-contract' })
      return {
        fixed: {
          contractSha256: latest.contractSha256,
          schemas: schemasOf(latest.inputSchema, latest.outputSchema),
        } satisfies FixedContract,
        input: latest.inputSchema,
        output: latest.outputSchema,
      }
    })

  /** the request a new formula's settled contract and confirmed cases make */
  const generateRequest = (as: Principal, request: Extract<FormulaStart, { mode: 'generate' }>) =>
    Effect.gen(function* () {
      const written = contractOfSpec(request.contract)
      if (!written.ok)
        return yield* new AssistFormulaContractInvalid({ problems: written.problems })
      // the contract compiled once, as every source will be: its identity is what they keep
      const probe = yield* Effect.result(
        candidates.evaluate(
          assembleSource(written.source, '', "(_input, q) => q.fail('contract probe')"),
          [],
          as,
        ),
      )
      if (probe._tag === 'Failure') {
        const failure = probe.failure
        if (
          failure._tag === 'ASSESSMENT_FORMULA_AUTHORING_BUSY' ||
          failure._tag === 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE' ||
          failure._tag === 'ACCESS_DENIED'
        ) {
          return yield* Effect.fail(failure)
        }
        return yield* new AssistFormulaContractInvalid({
          problems: [{ parameter: '', reason: 'refused' }],
        })
      }
      const parameters = parametersOfSpec(request.contract)
      if (request.cases.length > MAX_EVALUATION_CASES) {
        return yield* new AssistFormulaInputInvalid({ reason: 'too-many-cases' })
      }
      const confirmed: ExpectedCase[] = []
      for (const one of request.cases) {
        const converted = caseInputOf(one, parameters)
        if (!converted.ok) return yield* new AssistFormulaInputInvalid({ reason: 'case-invalid' })
        confirmed.push({
          name: one.name,
          input: converted.case.input as Record<string, unknown>,
          expected: one.expected,
        })
      }
      return {
        contractSource: written.source,
        fixed: fixedContractOf(probe.success),
        inputSchema: written.input as Record<string, unknown>,
        parameters,
        confirmed,
      }
    })

  /** the request a review or a change of the saved draft makes */
  const draftRequest = (draft: SavedDraft, as: Principal) =>
    Effect.gen(function* () {
      if (draft.draftTests.length > MAX_EVALUATION_CASES) {
        return yield* new AssistFormulaInputInvalid({ reason: 'too-many-cases' })
      }
      const contract = yield* contractOf(draft, as)
      const written = contractSource(contract.input, contract.output)
      if (!written.ok) {
        return yield* new AssistFormulaInputInvalid({ reason: 'contract-unwritable' })
      }
      return {
        contractSource: written.source,
        fixed: contract.fixed,
        inputSchema: contract.input as unknown as Record<string, unknown>,
        parameters: parametersOf(contract.input as unknown as Record<string, unknown>),
        confirmed: draft.draftTests.map((test) => ({
          name: test.name,
          input: test.input as Record<string, unknown>,
          expected: test.expected,
        })),
      }
    })

  const start: FormulaAssistService['Service']['start'] = (as, functionId, request) =>
    Effect.gen(function* () {
      const draft = yield* candidates.readDraft(functionId, as)
      const now = yield* availabilityOf(as.tenantId)
      if (now.state !== 'ready') return yield* new AssistUnavailable({ state: now.state })
      if (draft.archived) return yield* new AssistFormulaInputInvalid({ reason: 'archived' })
      const instruction = request.instruction?.trim() || null
      const rule = request.rule?.trim() || null
      if (request.mode === 'revise' && instruction === null) {
        return yield* new AssistFormulaInputInvalid({ reason: 'instruction-missing' })
      }
      if (request.mode === 'propose' && rule === null) {
        return yield* new AssistFormulaInputInvalid({ reason: 'rule-missing' })
      }
      if ((instruction?.length ?? 0) > INSTRUCTION_MOST || (rule?.length ?? 0) > RULE_MOST) {
        return yield* new AssistFormulaInputInvalid({ reason: 'too-long' })
      }
      const stored: StoredRequest =
        request.mode === 'propose'
          ? { mode: 'propose', rule: rule!, instruction, baseSource: draft.draftSourceTs }
          : {
              mode: request.mode,
              instruction: request.mode === 'review' ? null : instruction,
              rule,
              baseSource: draft.draftSourceTs,
              ...(request.mode === 'generate'
                ? yield* generateRequest(as, request)
                : yield* draftRequest(draft, as)),
            }
      const text = encodeRequest(stored)
      const at = new Date(yield* Clock.currentTimeMillis)
      const run = yield* usable(
        transaction(
          Effect.gen(function* () {
            const row = yield* insertRun({
              tenantId: as.tenantId,
              scope: { functionId, baseDraftRevision: draft.draftRevision },
              purpose: FORMULA_CANDIDATE,
              promptVersion:
                request.mode === 'propose' ? PROPOSAL_PROMPT_VERSION : FORMULA_PROMPT_VERSION,
              llmGeneration: now.generation,
              createdByUserId: as.userId,
              at,
            })
            yield* insertInput({
              runId: row.id,
              tenantId: as.tenantId,
              kind: 'formula',
              text,
              mediaType: null,
              bytes: null,
              digest: sha256(text),
              size: Buffer.byteLength(text, 'utf8'),
            })
            yield* addStep({ tenantId: as.tenantId, runId: row.id, code: 'queued', at })
            return row
          }),
        ),
      )
      yield* Queue.offer(wake, undefined)
      return runView(run, request.mode, [{ code: 'queued', at }])
    })

  const runDetail: FormulaAssistService['Service']['run'] = (as, runId) =>
    Effect.gen(function* () {
      const row = yield* ownRun(as, runId)
      const request = yield* requestOf(row.id)
      if (request === undefined) return yield* new AssistRunNotFound()
      const steps = yield* usable(stepsOf([row.id]))
      const rounds = yield* usable(formulaRoundsOf(as.tenantId, { runId: row.id }))
      const proposal =
        request.mode === 'propose' ? yield* usable(formulaProposalOf(as.tenantId, row.id)) : null
      return {
        run: runView(row, request.mode, steps),
        request: {
          instruction: request.instruction,
          rule: request.rule,
          baseSource: request.baseSource,
          confirmed: request.mode === 'propose' ? [] : request.confirmed,
        },
        rounds: rounds.map(roundView),
        proposal: proposal === null ? null : decodeProposal(proposal),
      }
    })

  const adopt: FormulaAssistService['Service']['adopt'] = (as, roundId, input) =>
    Effect.gen(function* () {
      const [round] = yield* usable(formulaRoundsOf(as.tenantId, { roundId }))
      if (round === undefined) return yield* new AssistFormulaRoundNotFound()
      const run = yield* ownRun(as, round.runId).pipe(
        Effect.catchTag('ASSIST_RUN_NOT_FOUND', () =>
          Effect.fail(new AssistFormulaRoundNotFound()),
        ),
      )
      // asking twice finds the first answer
      const earlier = yield* usable(formulaAdoptionByKey(as.tenantId, input.idempotencyKey))
      if (earlier !== undefined && String(earlier.roundId) === round.id) {
        return { draftRevision: Number(earlier.draftRevision) }
      }
      if (round.adoption !== null) return { draftRevision: round.adoption.draftRevision }
      const verdict = round.verdict as RoundVerdict | null
      if (verdict === null || !verdict.compiled) {
        return yield* new AssistFormulaRoundNotAdoptable({ reason: 'not-compiled' })
      }
      if (!verdict.contractKept) {
        return yield* new AssistFormulaRoundNotAdoptable({ reason: 'contract-changed' })
      }
      const functionId = run.functionId!
      const base = run.baseDraftRevision!
      // a new formula's cases were confirmed for its contract, and the draft's
      // tests were written for whatever it was before: they go with the source
      const request = yield* requestOf(run.id)
      const tests =
        request?.mode === 'generate' && request.confirmed.length > 0 ? request.confirmed : undefined
      const saved = yield* candidates
        .saveDraft(functionId, { expectedDraftRevision: base, sourceTs: round.source, tests }, as)
        .pipe(
          // a save that went through before its answer was lost: the draft
          // is this round's source, one revision after the run's
          Effect.catchTag('ASSESSMENT_FORMULA_DRAFT_CONFLICT', () =>
            Effect.gen(function* () {
              const now = yield* candidates.readDraft(functionId, as)
              if (now.draftRevision === base + 1 && now.draftSourceTs === round.source) {
                return { draftRevision: now.draftRevision }
              }
              return yield* new AssistFormulaDraftMoved({ draftRevision: now.draftRevision })
            }),
          ),
          Effect.catchTags({
            ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND: () =>
              Effect.fail(new AssistFormulaRoundNotFound()),
            ASSESSMENT_FORMULA_FUNCTION_ARCHIVED: () =>
              Effect.fail(new AssistFormulaDraftMoved({ draftRevision: base })),
          }),
        )
      const at = new Date(yield* Clock.currentTimeMillis)
      yield* usable(
        insertFormulaAdoption({
          tenantId: as.tenantId,
          roundId: round.id,
          functionId,
          fromDraftRevision: base,
          draftRevision: saved.draftRevision,
          idempotencyKey: input.idempotencyKey,
          adoptedByUserId: as.userId,
          at,
        }),
      )
      return { draftRevision: saved.draftRevision }
    })

  // --- the worker ---

  /** one claimed formula run, round after round, under a lease kept alive meanwhile */
  const process = (run: RunRow) =>
    Effect.gen(function* () {
      const functionId = run.functionId
      if (functionId === null) return yield* Effect.die(new Error(`run ${run.id} has no formula`))
      const nowDate = Effect.map(Clock.currentTimeMillis, (now) => new Date(now))
      /** a write made only while the lease is still this worker's */
      const held = <A, E, R>(write: Effect.Effect<A, E, R>) =>
        Effect.gen(function* () {
          const now = yield* nowDate
          const kept = yield* usable(
            transaction(
              Effect.gen(function* () {
                const mine = yield* holdRun({
                  runId: run.id,
                  leaseGeneration: run.leaseGeneration,
                  now,
                })
                if (!mine) return false
                yield* write
                return true
              }),
            ),
          )
          if (!kept) return yield* new LeaseLost()
        })
      const step = (code: string) =>
        Effect.flatMap(nowDate, (at) =>
          held(addStep({ tenantId: run.tenantId, runId: run.id, code, at })),
        )
      const finish = (status: 'succeeded' | 'failed' | 'cancelled', errorCode: string | null) =>
        Effect.gen(function* () {
          const now = yield* nowDate
          yield* usable(
            finishRun({
              runId: run.id,
              leaseGeneration: run.leaseGeneration,
              now,
              status,
              errorCode,
              expiresAt: new Date(now.getTime() + RETENTION_DAYS * DAY),
            }),
          )
        })

      /** a model that gave no answer: the run stops, and says why */
      const noAnswer = (failure: LlmFailure, kept: boolean) =>
        Effect.gen(function* () {
          const cancelled =
            failure._tag === 'LLM_RESULT_DISCARDED' ||
            (failure._tag === 'LLM_REFUSED' &&
              ['tenant-disabled', 'superseded', 'needs-confirmation'].includes(failure.reason))
          const code =
            failure._tag === 'LLM_REFUSED'
              ? failure.reason
              : failure._tag === 'LLM_PROVIDER_FAILED'
                ? failure.kind
                : failure._tag === 'LLM_OUTPUT_INVALID'
                  ? 'output-invalid'
                  : 'discarded'
          yield* step(cancelled ? 'cancelled' : 'no-answer')
          return yield* finish(cancelled ? 'cancelled' : kept ? 'succeeded' : 'failed', code)
        })

      /** a new formula's contract proposed: one answer, kept for a person to settle */
      const propose = (request: ProposalRequest) =>
        Effect.gen(function* () {
          // asked once; a run taken again after asking does not ask twice
          if ((yield* usable(countSteps(run.id, 'generate'))) > 0) {
            yield* step('end-budget')
            return yield* finish('failed', 'no-answer')
          }
          yield* step('generate')
          const answered = yield* withDb(
            llm.generateObject({
              tenantId: run.tenantId,
              purpose: FORMULA_CANDIDATE,
              dataClass: 'tenant_content',
              generation: run.llmGeneration,
              schema: ContractProposal,
              objectName: 'formula_contract_proposal',
              prompt: proposalPrompt({ rule: request.rule, scope: request.instruction }),
              maxOutputTokens: 8000,
              run: { ref: `assist-run:${run.id}`, budgetMicros: FORMULA_RUN_BUDGET_MICROS },
            }),
          ).pipe(Effect.result)
          if (answered._tag === 'Failure') return yield* noAnswer(answered.failure, false)
          const at = yield* nowDate
          yield* held(
            insertFormulaProposal({
              tenantId: run.tenantId,
              runId: run.id,
              proposal: Schema.encodeSync(ContractProposal)(answered.success.value),
              at,
            }),
          )
          yield* step('end-proposed')
          return yield* finish('succeeded', null)
        })

      const work = Effect.gen(function* () {
        const request = yield* requestOf(run.id)
        if (request === undefined) return yield* finish('cancelled', 'input-missing')
        // the requester's authority, asked again before anything is sent
        const as = onBehalfOf(run)
        const still = yield* Effect.result(candidates.readDraft(functionId, as))
        if (still._tag === 'Failure') return yield* finish('cancelled', 'access-lost')
        if (request.mode === 'propose') return yield* propose(request)
        const task = taskOf(request)
        const keyOf = keyOfFor(request)
        const roundInput = (source: string, suggestions: FormulaAnswer['suggestedCases']) => ({
          source,
          confirmed: request.confirmed,
          suggestions,
          parameters: request.parameters,
          fixed: request.fixed,
          keyOf,
          as,
        })
        // what an earlier holder kept, and how many answers it already asked for
        const kept = yield* usable(formulaRoundsOf(run.tenantId, { runId: run.id }))
        let generated = yield* usable(countSteps(run.id, 'generate'))
        // a new formula is written from the rule, not repaired from the draft
        // that stands in for it: there is no round before the first answer
        const base =
          request.mode === 'generate' ? null : yield* tried(roundInput(request.baseSource, []))
        let shown: Round | null = kept.length === 0 ? base : roundOf(kept.at(-1)!)
        let rounds = kept.length
        let end: EndReason
        for (;;) {
          if (shown?.evaluationError != null) {
            end = 'infrastructure'
            break
          }
          if (rounds > 0 && shown?.verdict?.regressionPassed === true) {
            end = 'passed'
            break
          }
          if (generated >= FORMULA_MAX_GENERATIONS) {
            end = 'budget'
            break
          }
          // the first request on the author's source is always made: with
          // nothing wrong to tell, it asks for a review or the change asked for
          const feedback = shown === null ? undefined : nextRequest('cases', shown, rounds === 0)
          if (feedback === STOP) {
            end = 'nothing-to-say'
            break
          }
          yield* step('generate')
          generated++
          const answered = yield* withDb(
            llm.generateObject({
              tenantId: run.tenantId,
              purpose: FORMULA_CANDIDATE,
              dataClass: 'tenant_content',
              generation: run.llmGeneration,
              schema: FormulaAnswer,
              objectName: 'formula_candidate',
              prompt:
                shown === null
                  ? firstPrompt(task, request.confirmed)
                  : repairPrompt(task, request.confirmed, shown.source, feedback),
              maxOutputTokens: 8000,
              run: { ref: `assist-run:${run.id}`, budgetMicros: FORMULA_RUN_BUDGET_MICROS },
            }),
          ).pipe(Effect.result)
          if (answered._tag === 'Failure') {
            // the rounds already kept stay worth reading; nothing more is asked
            return yield* noAnswer(answered.failure, rounds > 0)
          }
          const answer = answered.success.value
          const source = sourceOf(task, answer)
          const round = yield* tried(roundInput(source, answer.suggestedCases))
          rounds++
          const at = yield* nowDate
          yield* held(
            insertFormulaRound({
              tenantId: run.tenantId,
              runId: run.id,
              generation: rounds,
              source,
              answer: Schema.encodeSync(FormulaAnswer)(answer),
              // the suggestions left out ride with the verdict, so a reader can
              // tell which suggestion each result belongs to
              verdict:
                round.verdict === null
                  ? null
                  : { ...round.verdict, omittedSuggestions: round.omittedSuggestions },
              evaluationError: round.evaluationError,
              at,
            }),
          )
          // the same source back, still wrong: the next request would be this one again
          const unchanged =
            shown !== null && source === shown.source && round.verdict?.regressionPassed !== true
          shown = round
          if (unchanged) {
            end = 'no-progress'
            break
          }
        }
        yield* step(`end-${end}`)
        // a run ended by the infrastructure, with nothing to show, failed; any other ended
        return yield* finish(
          end === 'infrastructure' && rounds === 0 ? 'failed' : 'succeeded',
          end === 'infrastructure' ? (shown?.evaluationError ?? 'infrastructure') : null,
        )
      })

      // the lease is renewed while the work goes on; losing it stops the work
      const heartbeat = Effect.gen(function* () {
        for (;;) {
          yield* Effect.sleep(Duration.millis(RENEW_EVERY_MS))
          const now = yield* nowDate
          const kept = yield* usable(
            renewLease({
              runId: run.id,
              leaseGeneration: run.leaseGeneration,
              now,
              leaseMs: FORMULA_LEASE_MS,
            }),
          )
          if (!kept) return yield* new LeaseLost()
        }
      })
      yield* Effect.raceFirst(work, heartbeat).pipe(
        Effect.catchTag('LeaseLost', () =>
          Effect.logInfo(`assist run ${run.id}: lease lost, left to its new holder`),
        ),
      )
    })

  return {
    service: FormulaAssistService.of({ overview, start, run: runDetail, adopt }),
    process,
  }
})
