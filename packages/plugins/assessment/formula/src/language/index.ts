/**
 * What a language that formulas are written in comes down to.
 *
 * The library keeps, tries, publishes and scores by formulas without knowing
 * what any of them is written in. A language is a plugin of its own and brings
 * one thing: a way from a source and its parameters to a program
 * (`@qualy/program`), or to what is wrong with the source. Everything else -
 * what a formula is told, in which order, and how its answer is read - is
 * settled here, once, for every language and for both sides that run one.
 */

import {
  ProgramFailure,
  callProgram,
  type LoadedProgram,
  type ProgramAnswer,
  type ProgramFailureKind,
} from '@qualy/program'
import {
  canonicalDecimal,
  kindOf,
  validateInputProfile,
  type AtomicSchema,
  type InputSchema,
  type NormalizedInputSchema,
  type ProfileIssue,
} from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { validateValue } from '@qualy/value-schema/validate'

/** a formula as somebody writes it: the text, and what it has to be told */
export interface FormulaText {
  readonly source: string
  readonly parameters: NormalizedInputSchema
}

/** where in the source, counted from 1; a column counts utf-16 code units */
export interface FormulaPlace {
  readonly line: number
  readonly column: number
  readonly endLine: number
  readonly endColumn: number
}

export interface FormulaProblem {
  /** an error keeps the source from becoming a program, a warning does not */
  readonly severity: 'error' | 'warning'
  /** null when it is about the formula as a whole */
  readonly at: FormulaPlace | null
  /** the language's own code for it, for whoever has better words */
  readonly code: string
  readonly message: string
}

/** what the compiling was done with, kept beside a published version */
export type FormulaToolchain = Readonly<Record<string, string>>

export interface FormulaCompilation {
  /** null when something in `problems` is an error */
  readonly program: Uint8Array | null
  readonly problems: readonly FormulaProblem[]
  readonly toolchain: FormulaToolchain
}

/** nobody reads further, and a compiler can have thousands of them to say */
export const PROBLEMS_LIMIT = 100
const WORDS_LIMIT = 2_000

/** the problems worth passing on: the errors first, and no more than anybody reads */
export const foremostProblems = (problems: readonly FormulaProblem[]): readonly FormulaProblem[] =>
  [
    ...problems.filter(({ severity }) => severity === 'error'),
    ...problems.filter(({ severity }) => severity === 'warning'),
  ]
    .slice(0, PROBLEMS_LIMIT)
    .map((one) =>
      one.message.length > WORDS_LIMIT
        ? { ...one, message: one.message.slice(0, WORDS_LIMIT) }
        : one,
    )

/** a compiler that says nothing itself, because it did not come to an end or fell over */
export const COMPILER_FAILED = {
  overrun: {
    code: 'compiler-overrun',
    message: 'The compiler did not come to an end with this formula.',
  },
  broke: {
    code: 'compiler-broke',
    message: 'The compiler could not cope with this formula.',
  },
} as const

/** the compilation there is when the compiler itself has failed */
export const failedCompilation = (how: keyof typeof COMPILER_FAILED): FormulaCompilation => ({
  program: null,
  problems: [{ severity: 'error', at: null, ...COMPILER_FAILED[how] }],
  toolchain: {},
})

/**
 * How a parameter and an option of one are named: small words joined by single
 * underscores. Every language can take such a name over or turn it into one of
 * its own, and none has to say what it does with a space or a sign.
 */
export const FORMULA_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** the names alone, of whatever is there to have one */
const nameIssues = (parameters: unknown): readonly ProfileIssue[] => {
  const properties = isRecord(parameters) ? parameters['properties'] : null
  if (!isRecord(properties)) return []
  return Object.entries(properties).flatMap(([name, schema]) => {
    const options = isRecord(schema) && Array.isArray(schema['enum']) ? schema['enum'] : []
    return [
      { path: `properties.${name}`, name },
      ...options
        .filter((option) => typeof option === 'string')
        .map((option) => ({ path: `properties.${name}.enum.${option}`, name: option })),
    ]
      .filter((one) => !FORMULA_NAME.test(one.name))
      .map(({ path }) => ({ path, reason: 'formula-name-invalid' }))
  })
}

/**
 * What keeps an input schema from being a formula's parameters, all of it at
 * once: whoever corrects one thing should not be told of the next only then.
 */
export const parameterIssues = (parameters: unknown): readonly ProfileIssue[] => {
  const names = nameIssues(parameters)
  // a name has the rule of its own here, and is not found wrong twice
  const named = new Set(names.map(({ path }) => path))
  return [
    ...validateInputProfile(parameters).filter(
      ({ path, reason }) => reason !== 'parameter-name-invalid' || !named.has(path),
    ),
    ...names,
  ]
}

/**
 * The order a program is told its values in: by name. The order parameters
 * are shown in is a matter of the page's and may change under a published
 * program, which was compiled once.
 */
export const parameterOrder = (parameters: InputSchema): readonly string[] =>
  Object.keys(parameters.properties).sort()

/**
 * One value as a program is told it: a text as it is, a number in decimal
 * digits, yes and no as `true` and `false`, an option by its name, and a date
 * as `YYYY-MM-DD`. A decimal arrives already spelled the one way its value has.
 */
const told = (schema: AtomicSchema, value: unknown): string => {
  const kind = kindOf(schema)
  if (kind === 'integer') {
    if (typeof value === 'number') return String(value)
  } else if (kind === 'boolean') {
    if (typeof value === 'boolean') return String(value)
  } else if (typeof value === 'string') return value
  throw new TypeError(`a ${kind} parameter was handed something else`)
}

/** what the program is told, from an input its parameters have already admitted */
export const programValues = (
  parameters: InputSchema,
  input: Readonly<Record<string, unknown>>,
): readonly string[] =>
  parameterOrder(parameters).map((name) => told(parameters.properties[name]!, input[name]))

/** what `run` answers with; anything else is no answer of a formula's */
export const FORMULA_STATUS = Object.freeze({ amount: 0, refused: 1 })

/** code units of the reason a formula gives for refusing; the rest is left out */
export const REFUSAL_LIMIT = 2_048

/** words for people: whole characters, and none that a database has no room for */
const reasonFrom = (text: string): string =>
  text
    .replaceAll('\0', '')
    .slice(0, REFUSAL_LIMIT)
    .replace(/[\ud800-\udbff]$/, '')
    // half of a pair, which a program may well have cut one into
    .replace(/\p{Cs}/gu, '\ufffd')

/**
 * How a formula can fail to answer, which is never the same as refusing: a
 * refusal is the formula's own rule, a failure is a fault in it.
 */
export type FormulaFailure =
  | { readonly kind: ProgramFailureKind }
  /** it said something, but not an amount or a refusal */
  | { readonly kind: 'no-answer' }
  /** the amount is no score: too many places, or out of bounds */
  | { readonly kind: 'amount-invalid'; readonly amount: string; readonly reason: string }

export type FormulaAnswer =
  /** spelled the one way its value has, however the program spelled it */
  | { readonly outcome: 'amount'; readonly amount: string }
  | { readonly outcome: 'refused'; readonly reason: string }
  | { readonly outcome: 'failed'; readonly failure: FormulaFailure }

const failed = (failure: FormulaFailure): FormulaAnswer => ({ outcome: 'failed', failure })

/** the one reading of what a program answered */
export const readFormulaAnswer = ({ status, text }: ProgramAnswer): FormulaAnswer => {
  if (status === FORMULA_STATUS.refused) {
    return { outcome: 'refused', reason: reasonFrom(text) }
  }
  if (status !== FORMULA_STATUS.amount) return failed({ kind: 'no-answer' })
  const wrong = validateValue(SCORE_AMOUNT_SCHEMA, text)
  if (wrong.length > 0) {
    return failed({ kind: 'amount-invalid', amount: text, reason: wrong[0]!.reason })
  }
  return { outcome: 'amount', amount: canonicalDecimal(text) ?? text }
}

/** one run, on a thread its caller can end */
export const runFormula = (
  program: LoadedProgram,
  parameters: InputSchema,
  input: Readonly<Record<string, unknown>>,
): FormulaAnswer => {
  try {
    return readFormulaAnswer(callProgram(program, programValues(parameters, input)))
  } catch (error) {
    if (error instanceof ProgramFailure) return failed({ kind: error.kind })
    throw error
  }
}
