import { Effect, Schema } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { MAX_EVALUATION_CASES, type EvaluatedCase } from '@qualy/plugin-assessment-formula/plugin'
import { AssistFormulaInputInvalid } from '../errors.ts'
import { fixedContractOf, schemasOf } from '../formula-candidate.ts'
import type { Intent, WorkCase } from '../formula-edit.ts'
import { evaluateWithRetries } from './formula-flow.ts'

// What a formula run works from, settled when it is asked for.
//
// The formula as the author has it in the editor - saved or not - or a
// candidate of an earlier run the author goes on from. Its cases are sorted
// before anything is sent: those whose input and expectation fit the
// contract they were written for, those that only show what comes out, and
// those that do not fit, which are their author's to fix and no repair of
// the code is spent on. The editor's content the chain began from is kept
// beside it, so that a candidate is put into the editor only while the
// editor still holds what it was made from.

export const INSTRUCTION_MOST = 2_000
export const RULE_MOST = 20_000
/** the most source a request sends a model: a formula, not a library */
export const SOURCE_MOST = 60_000
const REPLY_MOST = 1_000

const Json = Schema.Record(Schema.String, Schema.Unknown)

const EditorTest = Schema.Struct({ name: Schema.String, input: Json, expected: Schema.String })

const StoredCase = Schema.Struct({
  name: Schema.String,
  input: Json,
  expected: Schema.NullOr(Schema.String),
  origin: Schema.Literals(['author', 'model']),
  fits: Schema.Boolean,
})

/** a run's request, as its temporary input keeps it */
export const StoredEdit = Schema.Struct({
  version: Schema.Literal('edit-1'),
  intent: Schema.Literals(['check', 'change', 'create']),
  instruction: Schema.NullOr(Schema.String),
  rule: Schema.NullOr(Schema.String),
  replies: Schema.Array(Schema.Struct({ about: Schema.String, answer: Schema.String })),
  source: Schema.String,
  cases: Schema.Array(StoredCase),
  /** each case's result on the source, where it compiled */
  before: Schema.Array(Schema.NullOr(Json)),
  /** the contract the source declares, or the newest published one where it does not compile */
  contract: Schema.NullOr(Schema.Struct({ input: Json, output: Json })),
  /** the contract a check keeps, words and all */
  fixed: Schema.NullOr(Schema.Struct({ contractSha256: Schema.String, schemas: Schema.String })),
  /** what the editor held when the chain of runs began: a candidate goes back only onto that */
  editorBase: Schema.Struct({
    source: Schema.String,
    tests: Schema.Array(EditorTest),
    draftRevision: Schema.Number,
  }),
  /** the round this run goes on from, if it does */
  from: Schema.NullOr(Schema.String),
})
export type StoredEdit = typeof StoredEdit.Type

/** a request kept before this shape: read for its history only */
const LegacyRequest = Schema.Struct({
  mode: Schema.Literals(['review', 'revise', 'propose', 'generate']),
  instruction: Schema.NullOr(Schema.String),
  rule: Schema.NullOr(Schema.String),
  baseSource: Schema.String,
})

export type Legacy = {
  readonly version: 'legacy'
  readonly intent: Intent
  readonly instruction: string | null
  readonly rule: string | null
  readonly source: string
}

const decodeStored = Schema.decodeUnknownOption(Schema.fromJsonString(StoredEdit))
const decodeLegacy = Schema.decodeUnknownOption(Schema.fromJsonString(LegacyRequest))
export const encodeStored = Schema.encodeSync(Schema.fromJsonString(StoredEdit))

/** a kept request, in this shape or as an older one is still read */
export const readRequest = (text: string): StoredEdit | Legacy | undefined => {
  const now = decodeStored(text)
  if (now._tag === 'Some') return now.value
  const old = decodeLegacy(text)
  if (old._tag === 'None') return undefined
  const { mode, instruction, rule, baseSource } = old.value
  return {
    version: 'legacy',
    intent: mode === 'review' ? 'check' : mode === 'revise' ? 'change' : 'create',
    instruction,
    rule,
    source: baseSource,
  }
}

/** what the author asks for, from where */
export interface EditStart {
  readonly intent: Intent
  readonly instruction?: string | undefined
  readonly rule?: string | undefined
  readonly replies?: readonly { readonly about: string; readonly answer: string }[] | undefined
  readonly base:
    | {
        readonly kind: 'editor'
        readonly source: string
        readonly tests: readonly {
          readonly name: string
          readonly input: Readonly<Record<string, unknown>>
          readonly expected: string
        }[]
        readonly draftRevision: number
      }
    | { readonly kind: 'round'; readonly roundId: string }
}

/** an earlier round a run goes on from, as its own run's owner may read it */
export interface PriorRound {
  readonly source: string
  readonly cases: readonly WorkCase[]
  readonly results: readonly (EvaluatedCase | null)[]
  readonly contract: { readonly input: object; readonly output: object } | null
  readonly request: StoredEdit
}

const invalid = (reason: AssistFormulaInputInvalid['reason']) =>
  Effect.fail(new AssistFormulaInputInvalid({ reason }))

/**
 * The request a start makes: the words checked, the base read, its cases
 * sorted on the base's own contract. A compiler that cannot answer now is
 * not the base's fault, and is said as such.
 */
export const prepareEdit = Effect.fn('FormulaRequest.prepare')(function* (input: {
  readonly as: Principal
  readonly start: EditStart
  readonly latest: { readonly inputSchema: object; readonly outputSchema: object } | null
  readonly prior: PriorRound | null
}) {
  const { start } = input
  const instruction = start.instruction?.trim() || null
  const rule = start.rule?.trim() || null
  const replies = (start.replies ?? [])
    .map((one) => ({ about: one.about.trim(), answer: one.answer.trim() }))
    .filter((one) => one.answer !== '')
  if (start.intent === 'change' && instruction === null && replies.length === 0) {
    return yield* invalid('instruction-missing')
  }
  if (start.intent === 'create' && rule === null && instruction === null) {
    return yield* invalid('rule-missing')
  }
  if (
    (instruction?.length ?? 0) > INSTRUCTION_MOST ||
    (rule?.length ?? 0) > RULE_MOST ||
    replies.length > 10 ||
    replies.some((one) => one.answer.length + one.about.length > REPLY_MOST)
  ) {
    return yield* invalid('too-long')
  }
  const common = {
    version: 'edit-1' as const,
    intent: start.intent,
    instruction,
    rule,
    replies,
  }

  if (start.base.kind === 'round') {
    const prior = input.prior!
    return {
      ...common,
      source: prior.source,
      cases: prior.cases.map((one) => ({ ...one, fits: one.fits ?? true })),
      before: prior.results as readonly (Record<string, unknown> | null)[],
      contract: prior.contract as StoredEdit['contract'],
      fixed:
        prior.contract === null
          ? null
          : {
              contractSha256: '',
              schemas: schemasOf(prior.contract.input, prior.contract.output),
            },
      editorBase: prior.request.editorBase,
      from: start.base.roundId,
    } satisfies StoredEdit
  }

  const base = start.base
  if (base.source.length > SOURCE_MOST) return yield* invalid('too-long')
  if (base.tests.length > MAX_EVALUATION_CASES) return yield* invalid('too-many-cases')
  // a case with no expectation only shows what comes out
  const cases = base.tests.map((test) => ({
    name: test.name,
    input: test.input,
    expected: test.expected.trim() === '' ? null : test.expected.trim(),
  }))
  const tried =
    base.source.trim() === ''
      ? null
      : yield* evaluateWithRetries(
          base.source,
          cases.map((one) => ({
            input: one.input,
            ...(one.expected === null ? {} : { expected: one.expected }),
          })),
          input.as,
        )
  if (tried?.outcome === 'unavailable') {
    return yield* Effect.fail(new FormulaUnavailableNow({ error: tried.error }))
  }
  const evaluation = tried?.outcome === 'evaluated' ? tried.evaluation : null
  const contract =
    evaluation !== null
      ? { input: evaluation.inputSchema, output: evaluation.outputSchema }
      : input.latest === null
        ? null
        : { input: input.latest.inputSchema, output: input.latest.outputSchema }
  return {
    ...common,
    source: base.source,
    cases: cases.map((one, index) => ({
      ...one,
      origin: 'author' as const,
      // where the source does not compile, nothing says a case does not fit
      fits: evaluation?.results[index]?.problems === undefined,
    })),
    before: cases.map(
      (_, index) => (evaluation?.results[index] ?? null) as Record<string, unknown> | null,
    ),
    contract: contract as StoredEdit['contract'],
    fixed:
      evaluation !== null
        ? fixedContractOf(evaluation)
        : contract === null
          ? null
          : { contractSha256: '', schemas: schemasOf(contract.input, contract.output) },
    editorBase: { source: base.source, tests: base.tests, draftRevision: base.draftRevision },
    from: null,
  } satisfies StoredEdit
})

/** the compiler or the sandbox could not take the formula now: asked again later, not refused */
export class FormulaUnavailableNow extends Schema.TaggedError<FormulaUnavailableNow>()(
  'FormulaUnavailableNow',
  { error: Schema.String },
) {}

/** whether a candidate keeps the contract a check holds it to: words, keys and labels included */
export const keepsContract = (
  fixed: StoredEdit['fixed'],
  candidate: { readonly contractSha256: string; readonly schemas: string },
) =>
  fixed === null ||
  ((fixed.contractSha256 === '' || fixed.contractSha256 === candidate.contractSha256) &&
    fixed.schemas === candidate.schemas)
