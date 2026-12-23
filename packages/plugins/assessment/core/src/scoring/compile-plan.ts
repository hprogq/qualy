/**
 * The one place a scoring configuration becomes an execution plan.
 *
 * Compiling proves what an administrator wrote against the calculator's own
 * contract and freezes the answer, so a scoring run executes it without
 * deciding anything. A save and a preview share this module, and so does
 * whatever proposes a question on somebody's behalf: there is one proof.
 */

import { Effect, Schema } from 'effect'
import {
  VALUE_SCHEMA_PROFILE_VERSION,
  assignmentPlan,
  normalizeAtomicSchema,
  validateAtomicProfile,
  type AtomicSchema,
  type NormalizedAtomicSchema,
} from '@qualy/value-schema'
import { REGEX_PROFILE_VERSION, patternIssues } from '@qualy/value-schema/regex'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { validateValue } from '@qualy/value-schema/validate'
import { canonicalizeValue } from '@qualy/value-schema/values'
import type {
  AggregatorDriver,
  BatchContext,
  CalculatorCompileContext,
  CalculatorContractError,
  CalculatorDefinition,
  CompiledCalculator,
  ItemTypeDriver,
} from '../plugin.ts'
import { SCORING_CONFIGURATION_VERSION, decodeConfiguration, versionOf } from './configuration.ts'
import {
  SCORING_PLAN_VERSION,
  own,
  runtimeRefIssues,
  sealed,
  type DefaultBinding,
  type ParameterBinding,
  type ScoringPlan,
} from './plan.ts'

/** what a compile refuses, in the same shape item configuration issues take */
export interface PlanIssue {
  readonly path: string
  readonly reason: string
}

/**
 * Who, if anyone, can determine a recognised fact for this question.
 *
 * The compiler needs this to answer one question honestly: can a recognition
 * with no evidence default ever be filled in? A reviewer can be asked for
 * one, and so can the member of staff recording an administrative fact - the
 * whole point of a reviewer-only field is that the student never claims it.
 * Nobody can be asked on a question that answers to nobody, and a derived
 * question has no filing and no determiner at all.
 */
export type RecognitionSource =
  /** a reviewer determines it while judging the claim */
  | 'review'
  /** the member of staff recording the fact determines it as they record */
  | 'administrative'
  /** the submission is the decision: whatever cannot be seeded is unfillable */
  | 'automatic'
  /** nobody files and nobody judges: a recognised fact has no author */
  | 'none'

/**
 * Who determines this question's recognised facts, from how it is filed and
 * how it is judged. Derived questions come first: nobody files them at all.
 *
 * A question may open more than one door, and every door has to be able
 * to finish the same determination: the answer is therefore the door that
 * can promise the least. A participant filing into a question nobody
 * reviews is the one door where nobody can be asked afterwards, so its
 * presence makes the whole question automatic; a participant filing into a
 * reviewed question is answered by the reviewer; a question only the office
 * records is answered by the office as it records.
 */
export const recognitionSourceOf = (input: {
  readonly interaction: 'entry' | 'task' | 'derived' | undefined
  readonly entryChannels: readonly ('participant' | 'administrative')[]
  readonly reviewMode: 'none' | 'workflow'
}): RecognitionSource =>
  input.interaction === 'derived'
    ? 'none'
    : input.entryChannels.includes('participant')
      ? input.reviewMode === 'none'
        ? 'automatic'
        : 'review'
      : 'administrative'

/**
 * What one calculator freezes for one configuration, or why it cannot.
 *
 * The seam a save and a preview share, so "the value the codec PRODUCED is
 * the value that runs" stays one rule rather than two spellings of it. A
 * codec is allowed to transform - fill a default, drop a stray key,
 * normalize a spelling - so handing the calculator the raw value after
 * checking the decoded one would execute a configuration nobody proved.
 * The built-in schemas happen to be identity codecs today; the contract
 * must not depend on that staying true.
 */
export const contractOf = (inputs: {
  readonly calculator: CalculatorDefinition
  readonly compile: CompileInputs['compile']
  readonly host: CalculatorCompileContext
  readonly config: unknown
}): Effect.Effect<
  { readonly contract: CompiledCalculator } | { readonly issues: readonly PlanIssue[] }
> =>
  Effect.gen(function* () {
    const config = yield* decode(
      inputs.calculator.configSchema as Schema.Codec<unknown>,
      inputs.config,
    )
    if (config._tag === 'None') {
      return {
        issues: [{ path: 'scoringConfig.calculator.config', reason: 'calculator-config-invalid' }],
      }
    }
    const compiled = yield* inputs
      .compile(inputs.calculator.ref, config.value, inputs.host)
      .pipe(Effect.result)
    if (compiled._tag === 'Failure') {
      // a calculator with a more precise refusal names it; the generic
      // contract-unavailable stays the honest fallback for those without
      return {
        issues: [
          {
            path: 'scoringConfig.calculator.config',
            reason: compiled.failure.code ?? 'calculator-contract-unavailable',
          },
        ],
      }
    }
    return { contract: compiled.success }
  })

export interface CompileInputs {
  readonly definitions: {
    readonly calculators: ReadonlyMap<string, CalculatorDefinition>
    readonly aggregators: ReadonlyMap<string, AggregatorDriver>
  }
  /**
   * The runtime catalog's compile, handed in as a closed function: this
   * module proves configurations, it does not hold services. What the
   * calculator freezes - contract, canonical config, runtime identity -
   * comes back through here.
   */
  readonly compile: (
    ref: string,
    config: unknown,
    context: CalculatorCompileContext,
  ) => Effect.Effect<CompiledCalculator, CalculatorContractError>
  /** where this compilation is happening, from the host's own reads - and
   *  the runtime identity the item's previous plan froze, when the SAME
   *  calculator is being recompiled: a compile that keeps it continues an
   *  existing binding, one that names another identity is a new binding */
  readonly host: CalculatorCompileContext
  readonly itemType: ItemTypeDriver | undefined
  readonly formConfig: unknown
  readonly scoringConfig: unknown
  readonly batch: BatchContext
  readonly recognitionSource: RecognitionSource
}

const decode = <A>(schema: Schema.Codec<A>, value: unknown) =>
  Effect.option(Schema.decodeUnknownEffect(schema)(value))

/**
 * Whether a value survives the jsonb column and the hash unchanged.
 *
 * A decoder is allowed to produce anything - a Date, a Map, a BigInt - and
 * the plan is stored as JSON and identified by a hash of JSON. A Date would
 * hash as one thing in memory and come back as another; a Map would land as
 * `{}` and the driver would execute a configuration nobody wrote; a BigInt
 * would blow up the save. So the execution config is held to exactly what
 * the column can say: finite numbers, strings, booleans, null, arrays, and
 * plain objects, all the way down. `undefined` is refused in both positions
 * because stringify erases the key or writes null - either way the stored
 * plan is not the proven one.
 */
const isJsonValue = (value: unknown, walking = new WeakSet<object>()): boolean => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object') return false
  // a cycle is not JSON either, and the answer has to be "no" rather than a
  // stack overflow on the way to saying so
  if (walking.has(value)) return false
  walking.add(value)
  if (Array.isArray(value)) return value.every((one) => isJsonValue(one, walking))
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  return Object.values(value as Record<string, unknown>).every((one) => isJsonValue(one, walking))
}

/**
 * Compile one item revision's scoring configuration, or say why not.
 *
 * The order is the order of proof: what the calculator needs, then that its
 * answer fits a score, then each parameter's binding, then how a reviewer's
 * form is seeded. A failure at any step is an issue on the path it belongs
 * to, and the caller collects them all.
 */
export const compileScoringPlan = (
  inputs: CompileInputs,
): Effect.Effect<{ readonly plan: ScoringPlan } | { readonly issues: readonly PlanIssue[] }> =>
  Effect.gen(function* () {
    // a configuration in a language this build does not speak is refused by
    // name, even when the database was written to directly
    if (versionOf(inputs.scoringConfig) !== SCORING_CONFIGURATION_VERSION) {
      return {
        issues: [{ path: 'scoringConfig.version', reason: 'authoring-version-unsupported' }],
      }
    }
    const decoded = yield* decodeConfiguration(inputs.scoringConfig)
    if (decoded._tag === 'None') {
      return { issues: [{ path: 'scoringConfig', reason: 'scoring-config-shape' }] }
    }
    const authoring = decoded.value
    const issues: PlanIssue[] = []

    const calculator = inputs.definitions.calculators.get(authoring.calculator.ref)
    if (calculator === undefined) {
      return {
        issues: [{ path: 'scoringConfig.calculator.ref', reason: 'calculator-not-installed' }],
      }
    }
    const aggregator = inputs.definitions.aggregators.get(authoring.aggregator.ref)
    if (aggregator === undefined) {
      issues.push({ path: 'scoringConfig.aggregator.ref', reason: 'aggregator-not-installed' })
    }

    // The compiler proves the driver configs itself rather than trusting
    // that whoever called it already did.
    let aggregatorConfig: unknown = authoring.aggregator.config
    if (aggregator !== undefined) {
      const folding = yield* decode(
        aggregator.configSchema as Schema.Codec<unknown>,
        authoring.aggregator.config,
      )
      if (folding._tag === 'None') {
        issues.push({
          path: 'scoringConfig.aggregator.config',
          reason: 'aggregator-config-invalid',
        })
      } else {
        aggregatorConfig = folding.value
      }
    }

    const compiled = yield* contractOf({
      calculator,
      compile: inputs.compile,
      host: inputs.host,
      config: authoring.calculator.config,
    })
    if ('issues' in compiled) return { issues: [...issues, ...compiled.issues] }
    const {
      inputSchema,
      outputSchema,
      contractHash,
      config: executionConfig,
      runtimeRef,
    } = compiled.contract
    // a reference the reader would refuse must never be written: the writer
    // holds it to the same lexical guard
    if (runtimeRef !== undefined && runtimeRefIssues(runtimeRef).length > 0) {
      return {
        issues: [{ path: 'scoringConfig.calculator', reason: 'calculator-runtime-ref-invalid' }],
      }
    }
    // what goes into the plan must come back out of the column identical
    if (!isJsonValue(executionConfig)) {
      return {
        issues: [
          ...issues,
          { path: 'scoringConfig.calculator.config', reason: 'calculator-config-not-json' },
        ],
      }
    }
    if (!isJsonValue(aggregatorConfig)) {
      issues.push({ path: 'scoringConfig.aggregator.config', reason: 'aggregator-config-not-json' })
    }

    // an item's amount has to be carryable by the platform's own amount, or
    // this question can never contribute a score to anybody
    const intoScore = assignmentPlan(outputSchema, normalizeAtomicSchema(SCORE_AMOUNT_SCHEMA))
    if (intoScore.kind !== 'direct') {
      issues.push({ path: 'scoringConfig.calculator', reason: 'output-not-a-score-amount' })
    }

    const { recognitions, bindings } = authoring
    // a derived question is granted to everyone on the roster: nobody files
    // it, nobody judges it, and there is no determination to be made
    if (inputs.recognitionSource === 'none' && Object.keys(recognitions).length > 0) {
      issues.push({ path: 'scoringConfig.recognitions', reason: 'recognition-without-determiner' })
    }
    // Every map below is keyed by strings out of a stored configuration.
    // A plain object literal would hand `__proto__` and `constructor` to JS
    // prototype semantics - assignment that does not create an own property,
    // and lookups that find something nobody wrote. A null-prototype object
    // has no such keys to reach, and `Object.hasOwn` is the only membership
    // question worth asking about one.
    const parameters: Record<string, ParameterBinding> = Object.create(null)
    const recognitionSchemas: Record<string, NormalizedAtomicSchema> = Object.create(null)
    const defaultBindings: Record<string, DefaultBinding> = Object.create(null)

    const bindable = new Map<string, { payloadKey: string; schema: AtomicSchema; always: boolean }>(
      (inputs.itemType?.bindableFields?.(inputs.formConfig, inputs.batch) ?? []).map((field) => [
        field.fieldId,
        { payloadKey: field.payloadKey, schema: field.schema, always: field.always },
      ]),
    )

    for (const [parameter, schema] of Object.entries(inputSchema.properties)) {
      const binding = own(bindings, parameter)
      if (binding === undefined) {
        issues.push({ path: `scoringConfig.bindings.${parameter}`, reason: 'binding-missing' })
        continue
      }
      if (binding.kind === 'constant') {
        const wrong = validateValue(normalizeAtomicSchema(schema), binding.value)
        if (wrong.length > 0) {
          issues.push({
            path: `scoringConfig.bindings.${parameter}`,
            reason: `constant-${wrong[0]!.reason}`,
          })
          continue
        }
        // the canonical spelling is frozen, so "3.0" and "3.00" are one
        // constant and one plan
        parameters[parameter] = {
          kind: 'constant',
          value: canonicalizeValue(schema, binding.value),
        }
        continue
      }
      const declared = own(recognitions, binding.recognitionId)
      if (declared === undefined) {
        issues.push({ path: `scoringConfig.bindings.${parameter}`, reason: 'recognition-unknown' })
        continue
      }
      // One determination answers one parameter. Two parameters reading the
      // same recognition would each prove their own type against it and the
      // last one written would decide what reviewers are actually validated
      // against - a plan that contradicts the proof that produced it. If a
      // question ever genuinely needs one fact in two places, that wants a
      // common schema proven into both, not a silent overwrite.
      if (Object.hasOwn(recognitionSchemas, binding.recognitionId)) {
        issues.push({
          path: `scoringConfig.bindings.${parameter}`,
          reason: 'recognition-reused',
        })
        continue
      }
      // The label an administrator gave the recognition rides in as the
      // schema's own title annotation - the annotation layer exists exactly
      // so presentation never needs a second protocol, and the semantic
      // body strips it, so renaming a recognition moves no hash.
      //
      // A refinement may narrow the parameter's type - the same fact with a
      // tighter admission, proven `direct` into it: a conversion is another
      // type wearing a costume, and is refused here however convertible.
      // The merged schema - refinement AND label - is validated as one
      // value before normalize ever sees it, so an unlawful label (too
      // long, say) is an issue on this recognition, never a TypeError.
      const semantic = declared.refinement ?? schema
      const presented = { ...semantic, title: declared.label }
      const wrongShape = validateAtomicProfile(presented)
      if (wrongShape.length > 0) {
        issues.push({
          path: `scoringConfig.recognitions.${binding.recognitionId}`,
          reason: `recognition-${wrongShape[0]!.reason}`,
        })
        continue
      }
      if (patternIssues(presented).length > 0) {
        issues.push({
          path: `scoringConfig.recognitions.${binding.recognitionId}`,
          reason: 'recognition-pattern-outside-dialect',
        })
        continue
      }
      const recognitionSchema = normalizeAtomicSchema(presented)
      const proof = assignmentPlan(recognitionSchema, normalizeAtomicSchema(schema))
      if (proof.kind !== 'direct') {
        issues.push({
          path: `scoringConfig.bindings.${parameter}`,
          reason:
            proof.kind === 'incompatible'
              ? `refinement-${proof.code}`
              : 'refinement-requires-conversion',
        })
        continue
      }
      parameters[parameter] = { kind: 'recognition', recognitionId: binding.recognitionId }
      recognitionSchemas[binding.recognitionId] = recognitionSchema

      const fieldId = declared.defaultFromFieldId
      if (fieldId === null) {
        // nobody seeds it, so somebody has to be able to determine it from
        // the material itself. A reviewer can; so can the member of staff
        // recording an administrative fact. On a question that answers to
        // nobody, or one nobody files at all, this recognition could never
        // be filled in and the item would fail to score every time.
        if (inputs.recognitionSource === 'none' || inputs.recognitionSource === 'automatic') {
          issues.push({
            path: `scoringConfig.recognitions.${binding.recognitionId}`,
            reason: 'recognition-unattainable',
          })
        }
        continue
      }
      const evidence = bindable.get(fieldId)
      if (evidence === undefined) {
        issues.push({
          path: `scoringConfig.recognitions.${binding.recognitionId}`,
          reason: 'default-field-unknown',
        })
        continue
      }
      // A question that answers to nobody has only its defaults. Seeding one
      // from a field a filing may not carry produces a claim that is
      // approved and cannot be scored - and there is no later moment where
      // anybody would be asked to fill it in.
      if (inputs.recognitionSource === 'automatic' && !evidence.always) {
        issues.push({
          path: `scoringConfig.recognitions.${binding.recognitionId}`,
          reason: 'default-field-not-guaranteed',
        })
        continue
      }
      const seeding = assignmentPlan(evidence.schema, recognitionSchema)
      if (seeding.kind === 'incompatible') {
        issues.push({
          path: `scoringConfig.recognitions.${binding.recognitionId}`,
          reason: `default-${seeding.code}`,
        })
        continue
      }
      defaultBindings[binding.recognitionId] = {
        fieldId,
        payloadKey: evidence.payloadKey,
        assignment: seeding,
      }
    }

    // a recognition nobody's parameter reads is a field reviewers would be
    // asked to determine for nothing
    for (const recognitionId of Object.keys(recognitions)) {
      if (!Object.hasOwn(recognitionSchemas, recognitionId)) {
        issues.push({
          path: `scoringConfig.recognitions.${recognitionId}`,
          reason: 'recognition-unbound',
        })
      }
    }
    for (const parameter of Object.keys(bindings)) {
      // by own property, like every other lookup here: a binding named
      // `constructor` would otherwise find something on Object's prototype
      // and read as a parameter the contract declares, so the binding would
      // be silently ignored rather than refused
      if (!Object.hasOwn(inputSchema.properties, parameter)) {
        issues.push({
          path: `scoringConfig.bindings.${parameter}`,
          reason: 'binding-unknown-parameter',
        })
      }
    }

    if (issues.length > 0) return { issues }

    return {
      plan: sealed({
        version: SCORING_PLAN_VERSION,
        // every proof above ran under exactly these two profiles
        valueSchemaProfileVersion: VALUE_SCHEMA_PROFILE_VERSION,
        regexProfileVersion: REGEX_PROFILE_VERSION,
        // what will execute, not what the administrator typed: the revision
        // keeps the authored spelling, the plan keeps the meaning, and two
        // spellings of one rule are one plan
        calculator: {
          ref: authoring.calculator.ref,
          config: executionConfig,
          contractHash,
          ...(runtimeRef === undefined ? {} : { runtimeRef }),
        },
        parameters,
        recognitionSchemas,
        defaultBindings,
        aggregator: { ref: authoring.aggregator.ref, config: aggregatorConfig },
        inputSchema,
        outputSchema,
      }),
    }
  })
