/**
 * What the compiler says, as the library's problems.
 *
 * It speaks of three files and the author wrote one. What it finds in that one
 * is passed on. An error in the two written around it only ever means that
 * `score` is missing or shaped otherwise, and is said as that - once, and only
 * when the author's own file is sound, because a formula that does not parse is
 * missing everything. And a field of `Input` that nobody reads is a parameter
 * people are asked for and nothing is done with, which is worth a word.
 */

import type { FormulaPlace, FormulaProblem } from '@qualy/plugin-assessment-formula/language'
import { isDateString } from '@qualy/value-schema'
import { ENTRY } from './given.ts'
import { parameterOf } from './names.ts'
import { argumentOf, codeOf } from './uses.ts'

interface Diagnostic {
  readonly level: string
  readonly error_code: number
  readonly path: string
  readonly loc: string
  readonly message: string
}

/** a `match` that leaves an option out: a formula that would stop half-way */
const PARTIAL_MATCH = 11
const FIELD_NEVER_READ = 7

/** what `ENTRY` brings on whoever writes it as asked: a formula need not refuse, nor look at what it is given */
const askedFor =
  (argument: string) =>
  ({ error_code, message }: Diagnostic): boolean =>
    error_code === 24 || (error_code === 2 && message.includes(`'${argument}'`))

const PLACE = /^(\d+):(\d+)-(\d+):(\d+)$/

/** the compiler counts characters and everybody else utf-16 code units, which differ from an emoji on */
const placed = (lines: readonly string[], loc: string): FormulaPlace | null => {
  const found = PLACE.exec(loc)
  if (found === null) return null
  const [line, column, endLine, endColumn] = found.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
  ]
  const units = (at: number, characters: number): number =>
    [...(lines[at - 1] ?? '')].slice(0, characters - 1).join('').length + 1
  return { line, column: units(line, column), endLine, endColumn: units(endLine, endColumn) }
}

const problemOf =
  (lines: readonly string[]) =>
  (one: Diagnostic): FormulaProblem => ({
    severity: one.level === 'error' || one.error_code === PARTIAL_MATCH ? 'error' : 'warning',
    at: placed(lines, one.loc),
    code: String(one.error_code),
    message: one.message
      .replace(/^(?:Error )?Warning \(\w+\): /, '')
      // a type is known here by its name alone, whatever package it is from
      .replace(/@[\w/]+\.(?=[A-Z])/g, ''),
  })

/** comments, texts, and what is written as a number or a day out of a text */
const WRITTEN = /\/\/.*|\b(dec|date)\(\s*("(?:[^"\\\n]|\\.)*")\s*\)|"(?:[^"\\\n]|\\.)*"/g

/** where `length` characters from here on stand, all on one line */
const placeAt = (source: string, from: number, length: number): FormulaPlace => {
  const before = source.slice(0, from).split(/\r\n|\r|\n/)
  const [line, column] = [before.length, before.at(-1)!.length + 1]
  return { line, column, endLine: line, endColumn: column + length }
}

/**
 * A number or a day that is none only shows where it is reached, which may be
 * long after the formula was published.
 */
const unreadable = (source: string): readonly FormulaProblem[] =>
  [...source.matchAll(WRITTEN)].flatMap(({ 0: whole, 1: kind, 2: text, index }) => {
    if (kind === undefined || text === undefined) return []
    const words = text.slice(1, -1)
    const number = kind === 'dec'
    if (number ? /^-?\d+(?:\.\d+)?$/.test(words) : isDateString(words)) return []
    return [
      {
        severity: 'error',
        at: placeAt(source, index + whole.indexOf('"'), text.length),
        code: number ? 'number' : 'date',
        message: number
          ? `${text} is no number. A number is written like dec("1.5").`
          : `${text} is no date. A date is written like date("2026-09-01").`,
      },
    ]
  })

/** a formula without the function that makes it one */
export const ENTRY_MISSING: FormulaProblem = {
  severity: 'error',
  at: null,
  code: 'entry',
  message: `The formula has to define \`${ENTRY}\`.`,
}

/** a formula that asks for something from outside, which is only seen once it is a program */
export const ASKS_OUTSIDE: FormulaProblem = {
  severity: 'error',
  at: null,
  code: 'outside',
  message: 'The formula uses something from outside a formula, such as a function of the host.',
}

/**
 * a formula with WebAssembly of its own that no program may have: it might come
 * to one score here and to another on the next machine
 */
export const INSTRUCTION_REFUSED: FormulaProblem = {
  severity: 'error',
  at: null,
  code: 'instruction',
  message: 'The WebAssembly in the formula uses an instruction that is not supported.',
}

/** what brings floating point into a formula, which cannot name its types: a conversion, or a number with a point */
const FLOATS = /\bto_(?:double|float)\b|(?<![\w.])\d[\d_]*\.(?:\d[\d_]*|(?![\w.]))/

/**
 * A formula that computes with floating point, in which 0.35 is not quite 0.35
 * and which can tell one processor from the next. That it does is for the
 * program to say; where it begins is a guess by the text.
 */
export const floatsIn = (source: string): FormulaProblem => {
  const found = FLOATS.exec(codeOf(source))
  return {
    severity: 'error',
    at: found === null ? null : placeAt(source, found.index, found[0].length),
    code: 'float',
    message: 'A formula cannot compute with floating point. Use `Decimal` instead.',
  }
}

const neverRead = ({ error_code, message }: Diagnostic): readonly FormulaProblem[] => {
  const field = /'(\w+)'/.exec(message)?.[1]
  if (error_code !== FIELD_NEVER_READ || field === undefined) return []
  const parameter = parameterOf(field)
  return [
    {
      severity: 'warning',
      at: null,
      code: 'parameter-unused',
      message: `The parameter \`${parameter}\` is never used.`,
      unused: parameter,
    },
  ]
}

export interface Files {
  /** the author's own, by the path the compiler calls it, and what it says */
  readonly authored: string
  readonly source: string
  /** the one that says what a formula is given */
  readonly given: string
}

export const problemsOf = (
  diagnostics: readonly string[],
  { authored, source, given }: Files,
): readonly FormulaProblem[] => {
  const all = diagnostics.map((one) => JSON.parse(one) as Diagnostic)
  const brought = askedFor(argumentOf(source))
  const own = [
    ...all
      .filter((one) => one.path === authored && !brought(one))
      .map(problemOf(source.split(/\r\n|\r|\n/))),
    ...unreadable(source),
  ]
  // what is never used is anybody's guess while something is still wrong
  const wrong = own.filter(({ severity }) => severity === 'error')
  if (wrong.length > 0) return wrong
  if (all.some(({ path, level }) => path !== authored && level === 'error')) {
    return [ENTRY_MISSING]
  }
  return [...own, ...all.filter(({ path }) => path === given).flatMap(neverRead)]
}
