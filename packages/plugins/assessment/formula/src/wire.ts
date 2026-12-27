import { Schema } from 'effect'
import { PROBLEMS_LIMIT, type FormulaProblem } from './language/index.ts'
import type { ExampleOutcome, ExampleReport } from './examples.ts'

// The shapes that requests, answers and refusals of this plugin have in
// common. Each is the wire's word for a type that is defined where it is
// used, and is held to it here.

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

export const formulaProblem = Schema.Struct({
  severity: Schema.Literals(['error', 'warning']),
  at: Schema.NullOr(
    Schema.Struct({ line: Count, column: Count, endLine: Count, endColumn: Count }),
  ),
  code: Schema.String,
  /** the compiler's own words: content for whoever wrote the formula, never copy */
  message: Schema.String,
  unused: Schema.optionalKey(Schema.String),
}) satisfies Schema.Schema<FormulaProblem>

export const formulaProblems = Schema.Array(formulaProblem).check(
  Schema.isMaxLength(PROBLEMS_LIMIT),
)

const exampleProblem = Schema.Struct({
  at: Schema.Literals(['input', 'expected']),
  parameter: Schema.optionalKey(Schema.String),
  reason: Schema.String,
  constraint: Schema.optionalKey(Schema.String),
})

const exampleFailure = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals([
      'given-too-long',
      'broke',
      'too-deep',
      'overrun',
      'no-answer',
      'too-slow',
    ]),
  }),
  Schema.Struct({
    kind: Schema.Literal('amount-invalid'),
    amount: Schema.String,
    reason: Schema.String,
  }),
])

const outcomes = {
  amount: { outcome: Schema.Literal('amount'), amount: Schema.String },
  refused: { outcome: Schema.Literal('refused'), reason: Schema.String },
  failed: { outcome: Schema.Literal('failed'), failure: exampleFailure },
  invalid: { outcome: Schema.Literal('invalid'), problems: Schema.Array(exampleProblem) },
  notRun: { outcome: Schema.Literal('not-run') },
} as const

export const exampleOutcome = Schema.Union([
  Schema.Struct(outcomes.amount),
  Schema.Struct(outcomes.refused),
  Schema.Struct(outcomes.failed),
  Schema.Struct(outcomes.invalid),
  Schema.Struct(outcomes.notRun),
]) satisfies Schema.Schema<ExampleOutcome>

const named = { name: Schema.String, expected: Schema.String }

export const exampleReport = Schema.Union([
  Schema.Struct({ ...named, ...outcomes.amount }),
  Schema.Struct({ ...named, ...outcomes.refused }),
  Schema.Struct({ ...named, ...outcomes.failed }),
  Schema.Struct({ ...named, ...outcomes.invalid }),
  Schema.Struct({ ...named, ...outcomes.notRun }),
]) satisfies Schema.Schema<ExampleReport>
