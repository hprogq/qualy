/**
 * The one way a stored plan becomes an executable one.
 *
 * A plan is a frozen promise, and reading it back with a cast is trusting
 * that nothing has ever written this column but this build. That is exactly
 * what stops being true during a rolling deployment: a newer server compiles
 * a plan in a shape this one does not know, and a cast would run it anyway -
 * silently, against somebody's score. So the version is checked, every proof
 * the compiler made is made again, the body is checked against the hash it
 * was stored with, and anything else is a refusal naming the revision.
 *
 * The hash alone could not do it: it proves that a body matches its own
 * identity, never that the body is a lawful plan, and a database write is
 * not a compiler. Rehashing is still what makes `planHash` a fact rather
 * than a decorative column.
 *
 * Callers turn a refusal into a defect rather than surfacing it: nothing a
 * participant or a reviewer did produced it, and there is no answer they
 * could give that would help. It reaches an operator, naming the revision.
 */

import { Data, Effect, Schema } from 'effect'
import {
  INTEGER_TO_DECIMAL,
  VALUE_SCHEMA_PROFILE_VERSION,
  assignmentPlan,
  normalizeAtomicSchema,
  normalizeInputSchema,
  validateAtomicProfile,
  validateInputProfile,
} from '@qualy/value-schema'
import { REGEX_PROFILE_VERSION, patternIssues } from '@qualy/value-schema/regex'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { validateValue } from '@qualy/value-schema/validate'
import { canonicalizeValue } from '@qualy/value-schema/values'
import { canonicalJson, hashCanonicalJson } from '@qualy/value-schema/hash'
import { decodeStrict, driverShape, versionOf } from './configuration.ts'
import {
  SCORING_PLAN_VERSION,
  own,
  runtimeRefIssues,
  semanticPlanBody,
  type ScoringPlan,
} from './plan.ts'

export class ScoringPlanUnreadable extends Data.TaggedError('ASSESSMENT_SCORING_PLAN_UNREADABLE')<{
  readonly revisionId: string
  readonly reason: string
}> {
  override get message() {
    return `scoring plan of item revision ${this.revisionId} cannot be executed: ${this.reason}`
  }
}

// The execution structure, deep: everything the evaluator dereferences has a
// shape here, so a plan that decodes is a plan that runs. The schemas inside
// stay unknown: they were normalized when the plan was compiled, and are
// proven again below. The converter vocabulary is closed per build: a stored
// plan naming one this build does not implement is refused here, not carried
// to a lookup that fails as somebody's input.
const planShape = Schema.Struct({
  version: Schema.Literal(SCORING_PLAN_VERSION),
  valueSchemaProfileVersion: Schema.Number,
  regexProfileVersion: Schema.Number,
  calculator: Schema.Struct({
    ref: Schema.String,
    config: Schema.Unknown,
    contractHash: Schema.String,
    runtimeRef: Schema.optional(
      Schema.Struct({ kind: Schema.String, id: Schema.String, sha256: Schema.String }),
    ),
  }),
  parameters: Schema.Record(
    Schema.String,
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal('constant'), value: Schema.Unknown }),
      Schema.Struct({ kind: Schema.Literal('recognition'), recognitionId: Schema.String }),
    ]),
  ),
  recognitionSchemas: Schema.Record(Schema.String, Schema.Unknown),
  defaultBindings: Schema.Record(
    Schema.String,
    Schema.Struct({
      fieldId: Schema.String,
      payloadKey: Schema.String,
      assignment: Schema.Union([
        Schema.Struct({ kind: Schema.Literal('direct') }),
        Schema.Struct({
          kind: Schema.Literal('convert'),
          converter: Schema.Literal(INTEGER_TO_DECIMAL),
        }),
      ]),
    }),
  ),
  aggregator: driverShape,
  inputSchema: Schema.Unknown,
  outputSchema: Schema.Unknown,
  planHash: Schema.String,
})

const UUIDV7_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export const readScoringPlan = (revision: {
  readonly id: string
  readonly scoringPlan: unknown
}): Effect.Effect<ScoringPlan, ScoringPlanUnreadable> =>
  Effect.gen(function* () {
    const refuse = (reason: string) =>
      new ScoringPlanUnreadable({ revisionId: revision.id, reason })
    // the version before anything else: a plan of a later language should be
    // refused as that, not as one with a key too many
    const version = versionOf(revision.scoringPlan)
    if (version !== SCORING_PLAN_VERSION) {
      return yield* refuse(
        `version ${String(version)}, and this build executes ${SCORING_PLAN_VERSION}`,
      )
    }
    const decoded = yield* decodeStrict(
      planShape as unknown as Schema.Codec<ScoringPlan>,
      revision.scoringPlan,
    )
    if (decoded._tag === 'None') return yield* refuse('not a plan this build can read')
    const plan = decoded.value
    // acceptance semantics first: schema bytes mean nothing until the
    // profile that interprets them is one this build certifies
    if (plan.valueSchemaProfileVersion !== VALUE_SCHEMA_PROFILE_VERSION) {
      return yield* refuse(
        `value-schema profile ${String(plan.valueSchemaProfileVersion)} is not certified by this build`,
      )
    }
    if (plan.regexProfileVersion !== REGEX_PROFILE_VERSION) {
      return yield* refuse(
        `regex profile ${String(plan.regexProfileVersion)} is not certified by this build`,
      )
    }
    const schemas: readonly (readonly [string, unknown])[] = [
      ['inputSchema', plan.inputSchema],
      ['outputSchema', plan.outputSchema],
      ...Object.entries(plan.recognitionSchemas).map(
        ([id, schema]) => [`recognitionSchemas.${id}`, schema] as const,
      ),
    ]
    const foreign = [
      ...validateInputProfile(plan.inputSchema),
      ...validateAtomicProfile(plan.outputSchema),
      ...Object.values(plan.recognitionSchemas).flatMap((schema) => validateAtomicProfile(schema)),
    ]
    if (foreign.length > 0) {
      return yield* refuse(
        `a stored schema is outside this build's value profile: ${foreign[0]!.reason}`,
      )
    }
    const dialect = schemas.flatMap(([, schema]) => patternIssues(schema))
    if (dialect.length > 0) {
      return yield* refuse(
        `a stored pattern is outside this build's regex profile: ${dialect[0]!.reason}`,
      )
    }
    // schemas are stored in their normalized representation, and the reader
    // proves it rather than trusting it: canonicalization for the hash would
    // forgive a denormalized spelling (a "3.00" decimal bound) that the
    // evaluator would then execute as written
    const denormalized =
      canonicalJson(normalizeInputSchema(plan.inputSchema)) !== canonicalJson(plan.inputSchema) ||
      canonicalJson(normalizeAtomicSchema(plan.outputSchema)) !==
        canonicalJson(plan.outputSchema) ||
      Object.values(plan.recognitionSchemas).some(
        (schema) => canonicalJson(normalizeAtomicSchema(schema)) !== canonicalJson(schema),
      )
    if (denormalized) {
      return yield* refuse('a stored schema is not in its normalized representation')
    }
    // identities: recognition ids are server-minted UUIDs, and a runtime
    // reference passes the same guard the writer holds it to
    for (const id of Object.keys(plan.recognitionSchemas)) {
      if (!UUIDV7_SHAPE.test(id)) {
        return yield* refuse('a recognition id is not a server-minted identity')
      }
    }
    if (plan.calculator.runtimeRef !== undefined) {
      const wrong = runtimeRefIssues(plan.calculator.runtimeRef)
      if (wrong.length > 0) {
        return yield* refuse(`the runtime reference is malformed: ${wrong[0]!}`)
      }
    }
    // the binding account: every contract parameter bound exactly once,
    // every recognition read exactly once, every default aimed at a
    // recognition that exists
    const parameterNames = Object.keys(plan.inputSchema.properties)
    const boundNames = Object.keys(plan.parameters)
    if (
      parameterNames.length !== boundNames.length ||
      !parameterNames.every((name) => Object.hasOwn(plan.parameters, name))
    ) {
      return yield* refuse('the bound parameters are not the contract parameters')
    }
    const readBy = new Set<string>()
    for (const [parameter, binding] of Object.entries(plan.parameters)) {
      if (binding.kind === 'constant') {
        const schema = own(plan.inputSchema.properties, parameter)
        if (schema === undefined) {
          return yield* refuse('the bound parameters are not the contract parameters')
        }
        const normalized = normalizeAtomicSchema(schema)
        if (validateValue(normalized, binding.value).length > 0) {
          return yield* refuse('a constant does not fit its parameter')
        }
        if (canonicalizeValue(schema, binding.value) !== binding.value) {
          return yield* refuse('a constant is not in its canonical spelling')
        }
        continue
      }
      const recognition = own(plan.recognitionSchemas, binding.recognitionId)
      if (recognition === undefined) {
        return yield* refuse('a binding names a recognition the plan does not declare')
      }
      if (!UUIDV7_SHAPE.test(binding.recognitionId)) {
        return yield* refuse('a recognition id is not a server-minted identity')
      }
      if (readBy.has(binding.recognitionId)) {
        return yield* refuse('one recognition stands in for two parameters')
      }
      readBy.add(binding.recognitionId)
      // the proof is re-made, not believed: a hash-consistent plan can carry
      // a widened recognition schema, and only recomputing the assignment
      // catches it. Nothing but direct will do - a refinement narrows, it
      // never converts.
      const parameterSchema = own(plan.inputSchema.properties, parameter)
      if (parameterSchema === undefined) {
        return yield* refuse('the bound parameters are not the contract parameters')
      }
      const actual = assignmentPlan(
        normalizeAtomicSchema(recognition),
        normalizeAtomicSchema(parameterSchema),
      )
      if (actual.kind !== 'direct') {
        return yield* refuse('a recognition no longer proves into its parameter')
      }
    }
    for (const id of Object.keys(plan.recognitionSchemas)) {
      if (!readBy.has(id)) {
        return yield* refuse('a recognition is declared but nothing reads it')
      }
    }
    for (const id of Object.keys(plan.defaultBindings)) {
      if (!Object.hasOwn(plan.recognitionSchemas, id)) {
        return yield* refuse('a default seeds a recognition the plan does not declare')
      }
    }
    // the answer still has to be a score
    const intoScore = assignmentPlan(
      normalizeAtomicSchema(plan.outputSchema),
      normalizeAtomicSchema(SCORE_AMOUNT_SCHEMA),
    )
    if (intoScore.kind !== 'direct') {
      return yield* refuse('the calculator output is no longer a score amount')
    }
    const { planHash, ...body } = plan
    const rehashed = yield* Effect.try({
      try: () => hashCanonicalJson(semanticPlanBody(body)),
      catch: () => refuse('not a plan this build can read'),
    })
    if (rehashed !== planHash) {
      return yield* refuse('the plan and the hash it was stored with disagree')
    }
    return plan
  })
