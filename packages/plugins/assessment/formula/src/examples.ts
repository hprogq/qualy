/**
 * An example of a formula: what it is told, and the amount it has to come to.
 *
 * Read the same way by everybody who tries one: the page its author writes in,
 * and the server before it publishes anything. Whoever runs the program brings
 * the answer. Whether an example can be asked at all, and whether the answer
 * is the right one, is settled here.
 */

import {
  canonicalDecimal,
  constraintOf,
  parameterSchemaAt,
  type AtomicSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { validateValue } from '@qualy/value-schema/validate'
import type { FormulaAnswer, FormulaFailure } from './language/index.ts'

/** as many as one formula has, and as many as are ever run in one go */
export const EXAMPLES_LIMIT = 50

export interface FormulaExample {
  readonly name: string
  readonly input: unknown
  readonly expected: string
}

export interface ExampleProblem {
  readonly at: 'input' | 'expected'
  /** the parameter it is about, unless the input is no set of values at all */
  readonly parameter?: string
  /** the rule that is broken, and what it asks for */
  readonly reason: string
  readonly constraint?: string
}

export type ExampleFailure =
  | FormulaFailure
  /** it comes to an end, but takes longer than whoever is scored can wait for */
  | { readonly kind: 'too-slow' }

export type ExampleOutcome =
  | Exclude<FormulaAnswer, { outcome: 'failed' }>
  | { readonly outcome: 'failed'; readonly failure: ExampleFailure }
  /** it could not even be asked */
  | { readonly outcome: 'invalid'; readonly problems: readonly ExampleProblem[] }
  /** one before it did not come to an end, and the rest were spared that */
  | { readonly outcome: 'not-run' }

/** an example and what became of it, as a published version keeps them */
export type ExampleReport = Pick<FormulaExample, 'name' | 'expected'> & ExampleOutcome

const problem = (
  at: ExampleProblem['at'],
  schema: AtomicSchema | undefined,
  reason: string,
  parameter?: string,
): ExampleProblem => {
  const constraint = schema === undefined ? undefined : constraintOf(schema, reason)
  return {
    at,
    ...(parameter === undefined ? {} : { parameter }),
    reason,
    ...(constraint === undefined ? {} : { constraint }),
  }
}

/** what keeps an example from being asked; one that expects nothing yet is only tried */
export const exampleProblems = (
  parameters: NormalizedInputSchema,
  { input, expected }: { readonly input: unknown; readonly expected?: string },
): readonly ExampleProblem[] => [
  ...validateValue(parameters, input).map(({ path, reason }) =>
    path.startsWith('/')
      ? problem('input', parameterSchemaAt(parameters, path), reason, path.slice(1))
      : problem('input', undefined, reason),
  ),
  ...(expected === undefined
    ? []
    : validateValue(SCORE_AMOUNT_SCHEMA, expected).map(({ reason }) =>
        problem('expected', SCORE_AMOUNT_SCHEMA, reason),
      )),
]

/** an amount has one spelling here, however it was typed */
export const passes = (expected: string, outcome: ExampleOutcome): boolean =>
  outcome.outcome === 'amount' && outcome.amount === canonicalDecimal(expected)

/**
 * One round of examples: yields the input of every one that can be asked, is
 * told what the formula made of it, and returns what became of them all.
 *
 * Whoever drives it brings the way to run one. An example that does not come
 * to an end costs all the time there is for one, so the first of them ends the
 * round.
 */
export function* examine(
  parameters: NormalizedInputSchema,
  examples: readonly { readonly input: unknown; readonly expected?: string }[],
): Generator<Readonly<Record<string, unknown>>, readonly ExampleOutcome[], ExampleOutcome> {
  const outcomes: ExampleOutcome[] = []
  let ended = true
  for (const example of examples) {
    const problems = exampleProblems(parameters, example)
    if (problems.length > 0) {
      outcomes.push({ outcome: 'invalid', problems })
      continue
    }
    if (!ended) {
      outcomes.push({ outcome: 'not-run' })
      continue
    }
    const outcome = yield example.input as Readonly<Record<string, unknown>>
    if (outcome.outcome === 'failed' && outcome.failure.kind === 'overrun') ended = false
    outcomes.push(outcome)
  }
  return outcomes
}
