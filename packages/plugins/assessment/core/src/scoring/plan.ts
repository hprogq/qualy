/**
 * The plan a question's scoring configuration is compiled into.
 *
 * An administrator writes intent: which arithmetic, which aggregation, and
 * which recognized facts feed which of its parameters. A plan is that intent
 * with nothing left to decide: every parameter bound exactly once, every
 * binding proven assignable against the calculator's own contract, every
 * conversion recorded by name. It is frozen onto the item revision, so what
 * an entry was scored by is a fact rather than a re-derivation.
 *
 * `./compile-plan.ts` is the only thing that writes one, and
 * `./read-plan.ts` the only way a stored one becomes executable. Nothing in
 * the three knows what a competition, an evidence field or a formula is:
 * they know parameters, schemas and assignability - the vocabulary of
 * @qualy/value-schema, which is the only type language this system has.
 */

import {
  assignmentPlan,
  canonicalizeAtomicSchema,
  canonicalizeInputSchema,
  type AssignmentPlan,
  type NormalizedAtomicSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { canonicalizeValue } from '@qualy/value-schema/values'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { FrozenCalculatorContract, RuntimeRef } from '../plugin.ts'

/**
 * How one calculator parameter gets its value at scoring time.
 *
 * A recognition feeds its parameter as it stands: narrowing what may be
 * recognized is the same fact held tighter, never another type, so there is
 * nothing to convert on the way in.
 */
export type ParameterBinding =
  | { readonly kind: 'constant'; readonly value: unknown }
  | { readonly kind: 'recognition'; readonly recognitionId: string }

/** where a recognition starts from, before anybody has determined it */
export interface DefaultBinding {
  /** the field's identity, for reasoning about compatibility */
  readonly fieldId: string
  /** the payload address the seed is read from, which is not the identity */
  readonly payloadKey: string
  readonly assignment: AssignmentPlan
}

/**
 * The plan language this build writes and reads.
 *
 * It is the language's own version, not the calculator's. A plan is never
 * rewritten, so a later language means new revisions compile differently,
 * and a build that does not speak it refuses to read rather than guesses.
 */
export const SCORING_PLAN_VERSION = 1

export interface ScoringPlan {
  readonly version: typeof SCORING_PLAN_VERSION
  /**
   * The acceptance semantics the schemas below were proven under. The hash
   * vouches for their bytes, never for the rules that interpret them.
   */
  readonly valueSchemaProfileVersion: number
  readonly regexProfileVersion: number
  readonly calculator: {
    readonly ref: string
    readonly config: unknown
    /** the contract this plan was proven against */
    readonly contractHash: string
    /** the exact runtime fact this plan is bound to, when there is one */
    readonly runtimeRef?: RuntimeRef
  }
  /** every parameter the contract requires, bound exactly once */
  readonly parameters: Readonly<Record<string, ParameterBinding>>
  /** what each recognition id admits, frozen for the reviewers who fill it */
  readonly recognitionSchemas: Readonly<Record<string, NormalizedAtomicSchema>>
  /** which evidence field seeds a recognition, and how it converts */
  readonly defaultBindings: Readonly<Record<string, DefaultBinding>>
  readonly aggregator: { readonly ref: string; readonly config: unknown }
  /** the calculator's own input contract, for validating an assembled input */
  readonly inputSchema: NormalizedInputSchema
  readonly outputSchema: NormalizedAtomicSchema
  readonly planHash: string
}

const SHA256_HEX = /^[0-9a-f]{64}$/

/**
 * The one lexical guard a runtime reference must pass, shared by the writer
 * and the reader: a plan that stores a reference the reader would refuse
 * must never be written in the first place. `id` stays opaque - the core
 * does not know what kind of identity a stored program names - but a field
 * called sha256 has to actually be one.
 */
export const runtimeRefIssues = (ref: RuntimeRef): readonly string[] => [
  ...(ref.kind.length === 0 ? ['kind is empty'] : []),
  ...(ref.id.length === 0 ? ['id is empty'] : []),
  ...(SHA256_HEX.test(ref.sha256) ? [] : ['sha256 is not 64 lowercase hex characters']),
]

/**
 * A lookup that only ever finds what somebody actually wrote.
 *
 * Configuration keys are chosen by administrators, and plain property access
 * answers `constructor` and `toString` from the prototype - so a recognition
 * named `constructor` would read as declared without anybody declaring it.
 */
export const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string) =>
  record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined

/**
 * The body a plan's identity is taken over.
 *
 * Semantic only: schemas go in as their canonical forms, so renaming a
 * label - which is what an administrator does most - leaves the hash exactly
 * where it was. What must move it is anything that changes what the plan
 * computes or admits, the program behind it included.
 *
 * Exported so suites can forge hash-consistent bodies and prove the reader
 * judges content, not just integrity.
 */
export const semanticPlanBody = (plan: Omit<ScoringPlan, 'planHash'>) => ({
  version: plan.version,
  valueSchemaProfileVersion: plan.valueSchemaProfileVersion,
  regexProfileVersion: plan.regexProfileVersion,
  calculator: {
    ref: plan.calculator.ref,
    config: plan.calculator.config,
    contractHash: plan.calculator.contractHash,
    ...(plan.calculator.runtimeRef === undefined ? {} : { runtimeRef: plan.calculator.runtimeRef }),
  },
  parameters: plan.parameters,
  recognitionSchemas: Object.fromEntries(
    Object.entries(plan.recognitionSchemas).map(([id, schema]) => [
      id,
      canonicalizeAtomicSchema(schema),
    ]),
  ),
  defaultBindings: plan.defaultBindings,
  aggregator: plan.aggregator,
  inputSchema: canonicalizeInputSchema(plan.inputSchema),
  outputSchema: canonicalizeAtomicSchema(plan.outputSchema),
})

/** a plan with its identity, which is what is stored */
export const sealed = (body: Omit<ScoringPlan, 'planHash'>): ScoringPlan => ({
  ...body,
  planHash: hashCanonicalJson(semanticPlanBody(body)),
})

/** what one plan froze about its calculator, in the shape the runtime half consumes */
export const frozenCalculatorOf = (plan: ScoringPlan): FrozenCalculatorContract => ({
  config: plan.calculator.config,
  contractHash: plan.calculator.contractHash,
  ...(plan.calculator.runtimeRef === undefined ? {} : { runtimeRef: plan.calculator.runtimeRef }),
  inputSchema: plan.inputSchema,
  outputSchema: plan.outputSchema,
  valueSchemaProfileVersion: plan.valueSchemaProfileVersion,
  regexProfileVersion: plan.regexProfileVersion,
})

/**
 * The part of the arithmetic one determination meets on its own: the
 * calculator and what each of its parameters is bound to. The aggregator
 * folds many amounts into a question's subtotal and never sees a single
 * determination, so it stays out.
 */
const recognitionEvaluationBody = (plan: ScoringPlan) => ({
  calculator: plan.calculator,
  parameters: Object.fromEntries(
    Object.entries(plan.parameters).map(([parameter, binding]) => {
      const schema = own(plan.inputSchema.properties, parameter)
      return [
        parameter,
        binding.kind === 'constant' && schema !== undefined
          ? { kind: 'constant', value: canonicalizeValue(schema, binding.value) }
          : binding,
      ]
    }),
  ),
})

/**
 * The identity of the arithmetic alone: would the same already-determined
 * values score the same? Presentation and admission stay out - labels,
 * refinements, default seeding, the schemas themselves - because they shape
 * what MAY be determined, not what a given determination computes. Computed
 * fresh per call and stored nowhere.
 */
export const evaluationHash = (plan: ScoringPlan): string =>
  hashCanonicalJson({ ...recognitionEvaluationBody(plan), aggregator: plan.aggregator })

/**
 * Would the same already-determined values be worth the same amount?
 *
 * Narrower than `evaluationHash` by exactly the aggregator: a question
 * switching from a sum to a maximum changes its subtotal without changing
 * what any one determination is worth, and the trial that re-runs every
 * standing determination through a candidate rule is asking only the latter.
 */
export const recognitionEvaluationHash = (plan: ScoringPlan): string =>
  hashCanonicalJson(recognitionEvaluationBody(plan))

/**
 * Whether every determination one contract can produce is one the other
 * would accept.
 *
 * Not "do these two plans look alike" - the question is about VALUES. A
 * round that opened yesterday judges by yesterday's contract and settles
 * under it; scoring then reads the question's current plan. So the honest
 * test is: could this round determine something the current plan cannot
 * read? It could, unless every recognition it may fill is one the new plan
 * also names, admitting at least everything the old one did.
 *
 * A recognition the new plan adds is just as fatal as one it removes: the
 * old contract will never fill it, and the determination reaches scoring
 * incomplete.
 */
export const carriesInto = (
  before: Readonly<Record<string, NormalizedAtomicSchema>>,
  after: Readonly<Record<string, NormalizedAtomicSchema>>,
): boolean => {
  const names = Object.keys(before)
  if (names.length !== Object.keys(after).length) return false
  return names.every((name) => {
    const wanted = own(after, name)
    // direct, not convert: nothing converts a stored determination on the
    // way into the arithmetic, so a value that would need converting is a
    // value this plan cannot read
    return wanted !== undefined && assignmentPlan(before[name]!, wanted).kind === 'direct'
  })
}
