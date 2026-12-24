import {
  choiceLabel,
  constraintOf,
  displayTitle,
  inputOrder,
  kindOf,
  parameterSchemaAt,
  type AtomicSchema,
  type ChoiceSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import type { ExampleFailure, ExampleOutcome, ExampleProblem } from '../../examples.ts'
import { kindWords } from './kind-words.ts'
import * as m from '#messages'

// What a run, a publication's report or a field says, in the author's language
// rather than the validator's. The draft's examples and a publication's frozen
// report speak about the same kinds of outcome, so both read them through these.

export const reasonWords = ({ reason, constraint = '' }: Omit<ExampleProblem, 'at'>): string => {
  switch (reason) {
    case 'x-qualy-maximum':
    case 'maximum':
      return m.reason_overMax({ constraint })
    case 'x-qualy-minimum':
    case 'minimum':
      return m.reason_underMin({ constraint })
    case 'x-qualy-maxScale':
      return m.reason_scale({ constraint })
    case 'x-qualy-dateMaximum':
      return m.reason_afterLatest({ constraint })
    case 'x-qualy-dateMinimum':
      return m.reason_beforeEarliest({ constraint })
    case 'maxLength':
      return m.reason_tooLong({ constraint })
    case 'minLength':
      return m.reason_tooShort({ constraint })
    case 'enum':
      return m.reason_enum({ constraint })
    case 'type':
    case 'format':
      return m.reason_kind({ kind: kindWords(constraint) })
    case 'pattern':
      return m.reason_pattern({ constraint })
    case 'required':
      return m.reason_missing()
    case 'additionalProperties':
      return m.reason_extra()
    default:
      return m.reason_other({ reason })
  }
}

const amountWords = (reason: string): string =>
  reason === 'x-qualy-maxScale' ? m.failure_amountPlaces() : m.failure_amountRange()

/** how a formula failed to answer, and what to do about it */
export const failureWords = (failure: ExampleFailure): string => {
  switch (failure.kind) {
    case 'given-too-long':
      return m.failure_givenTooLong()
    case 'broke':
      return m.failure_broke()
    case 'too-deep':
      return m.failure_tooDeep()
    case 'overrun':
      return m.failure_overrun()
    case 'too-slow':
      return m.failure_tooSlow()
    case 'no-answer':
      return m.failure_noAnswer()
    case 'amount-invalid':
      return m.failure_amount({ amount: failure.amount, detail: amountWords(failure.reason) })
  }
}

/** what a run came to beyond an amount, or nothing where the amount says it all */
export const outcomeWords = (
  outcome: ExampleOutcome,
  schema: NormalizedInputSchema | null,
  locale: string,
): string | null => {
  switch (outcome.outcome) {
    case 'amount':
      return null
    case 'refused':
      return m.report_refusal({ message: outcome.reason })
    case 'failed':
      return failureWords(outcome.failure)
    case 'not-run':
      return m.report_notRun()
    case 'invalid':
      return outcome.problems.map((problem) => problemOfExample(problem, schema, locale)).join(' ')
  }
}

/** what keeps an example from being asked, said about the parameter by its title */
export const problemOfExample = (
  problem: ExampleProblem,
  schema: NormalizedInputSchema | null,
  locale: string,
): string => {
  if (problem.at === 'expected') return m.report_problemExpected({ detail: reasonWords(problem) })
  const name = problem.parameter ?? ''
  const parameter =
    schema !== null && Object.hasOwn(schema.properties, name)
      ? displayTitle(schema.properties[name]!, name, locale)
      : name
  return m.report_problemInput({ parameter, detail: reasonWords(problem) })
}

/** one parameter of a case, as a reader of the form would name it */
export interface InputFact {
  readonly label: string
  readonly value: string
}

/**
 * A case's input as the author reads it: the parameters under their titles, in
 * the order they are shown in, with choices and yes-or-no answers in words. A
 * value of a parameter there is no longer goes last, under the name it had.
 */
export const inputFactsOf = (
  locale: string,
  schema: NormalizedInputSchema | null,
  value: unknown,
): readonly InputFact[] => {
  if (value === undefined) return []
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return [{ label: '', value: JSON.stringify(value) }]
  const held = value as Record<string, unknown>
  const keys =
    schema === null
      ? Object.keys(held)
      : [
          ...inputOrder(schema).filter((key) => Object.hasOwn(held, key)),
          ...Object.keys(held).filter((key) => !Object.hasOwn(schema.properties, key)),
        ]
  return keys.map((key) => {
    const field =
      schema !== null && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined
    const one = held[key]
    const words =
      typeof one === 'boolean'
        ? (one ? m.value_yes : m.value_no)()
        : field !== undefined && typeof one === 'string' && kindOf(field) === 'choice'
          ? choiceLabel(field as ChoiceSchema, one, locale)
          : typeof one === 'string'
            ? one
            : JSON.stringify(one)
    return { label: field === undefined ? key : displayTitle(field, key, locale), value: words }
  })
}

/** what stops one field of a try or an example, in the author's words */
export const fieldIssueWords = (schema: AtomicSchema | undefined, reason: string): string => {
  switch (reason) {
    case 'required':
      return m.editor_fieldRequired()
    case 'not-an-integer':
      return m.editor_fieldNotInteger()
    case 'not-a-decimal':
      return m.editor_fieldNotDecimal()
    default: {
      const constraint = schema === undefined ? undefined : constraintOf(schema, reason)
      return reasonWords({ reason, ...(constraint === undefined ? {} : { constraint }) })
    }
  }
}

/** a form's field problems, keyed by parameter */
export const inputIssueWords = (
  schema: NormalizedInputSchema,
  issues: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> =>
  new Map(
    [...issues].map(([field, reason]) => [
      field,
      fieldIssueWords(field === '' ? undefined : parameterSchemaAt(schema, `/${field}`), reason),
    ]),
  )
