/**
 * A language made up for tests: the least there can be of one that still goes
 * all the way, from a text over a program to an amount. It has no arithmetic.
 *
 *   # a score for a prize
 *   when level is first: give 3
 *   when level is second: give points
 *   when level is third: refuse no such prize
 *   give 0
 *
 * The first line that applies is the answer. `give` takes an amount or a
 * parameter, `when` compares a parameter with what it is told as. `loop`,
 * `trap` and `deep` fail in the three ways a program can.
 */

import { END } from '@qualy/program'
import { GIVEN_AT, op, programOf, wordsOf } from '@qualy/program/testkit'
import {
  FORMULA_STATUS,
  parameterOrder,
  type FormulaCompilation,
  type FormulaPlace,
  type FormulaProblem,
  type FormulaText,
} from '../language/index.ts'

/** `FormulaLanguageDeclaration` of it */
export const PLAIN = {
  id: 'plain',
  name: 'Plain',
  guide: 'A line is `give <amount>`, or `when <parameter> is <value>: give <amount>`.',
} as const

const LINE = /^(?:when (\S+) is ([^:]*): )?(give|refuse|loop|trap|deep)(?: (.+))?$/
const AMOUNT = /^-?\d+(?:\.\d+)?$/
/** texts are kept below what a program is given, a word per unit */
const TEXTS_AT = 0x100

/** passes one value over, its `END` included; local 0 is where it is */
const skip = [
  ...op.loop,
  ...op.localGet(0),
  ...op.load,
  ...op.constant(END),
  ...op.notEqual,
  ...op.localGet(0),
  ...op.constant(4),
  ...op.add,
  ...op.localSet(0),
  ...op.brIf(0),
  ...op.end,
]

const goTo = (parameter: number): readonly number[] => [
  ...op.constant(GIVEN_AT),
  ...op.localSet(0),
  ...Array.from({ length: parameter }, () => skip).flat(),
]

/** `then` where the value at local 0 is exactly this one */
const whenIt = (is: string, then: readonly number[]): readonly number[] => {
  const units = [...Array(is.length)].map((_, at) => is.charCodeAt(at))
  return [
    ...[...units, END].flatMap((unit, at) => [
      ...op.localGet(0),
      ...op.constant(at * 4),
      ...op.add,
      ...op.load,
      ...op.constant(unit),
      ...op.equal,
      ...op.if,
    ]),
    ...then,
    ...Array.from({ length: units.length + 1 }, () => op.end).flat(),
  ]
}

export const compilePlain = ({ source, parameters }: FormulaText): FormulaCompilation => {
  const order = parameterOrder(parameters)
  const problems: FormulaProblem[] = []
  const data: { at: number; bytes: Uint8Array }[] = []
  const run: number[] = []
  const uses: Record<string, FormulaPlace[]> = {}
  let free = TEXTS_AT

  const text = (value: string): readonly number[] => {
    const at = free
    const bytes = wordsOf(value)
    data.push({ at, bytes })
    free += bytes.length
    return op.constant(at)
  }
  const answer = (at: readonly number[], status: number): readonly number[] => [
    ...at,
    ...op.globalSet(1),
    ...op.constant(status),
    ...op.return,
  ]

  source.split('\n').forEach((line, index) => {
    const words = line.trim()
    if (words === '' || words.startsWith('#')) return
    const placeOf = (about: string): FormulaPlace => {
      const column = line.indexOf(about) + 1
      return { line: index + 1, column, endLine: index + 1, endColumn: column + about.length }
    }
    const wrong = (code: string, message: string, about = words) =>
      problems.push({ severity: 'error', at: placeOf(about), code, message })
    const parameter = (name: string): number => {
      const at = order.indexOf(name)
      if (at < 0) wrong('no-parameter', `There is no parameter called ${name}.`, name)
      else (uses[name] ??= []).push(placeOf(name))
      return Math.max(at, 0)
    }

    const [, asked, is, verb, rest] = LINE.exec(words) ?? []
    if (verb === undefined || (rest === undefined) === (verb === 'give' || verb === 'refuse')) {
      wrong('no-rule', 'This line says nothing a formula can do.')
      return
    }
    const does = (): readonly number[] => {
      if (verb === 'loop') return [...op.loop, ...op.br(0), ...op.end]
      if (verb === 'trap') return op.unreachable
      if (verb === 'deep') return [...op.call(1), ...op.return]
      if (verb === 'refuse') return answer(text(rest!), FORMULA_STATUS.refused)
      if (AMOUNT.test(rest!)) return answer(text(rest!), FORMULA_STATUS.amount)
      return [...goTo(parameter(rest!)), ...answer(op.localGet(0), FORMULA_STATUS.amount)]
    }
    run.push(
      ...(asked === undefined ? does() : [...goTo(parameter(asked)), ...whenIt(is!, does())]),
    )
  })

  const toolchain = { plain: '1' }
  if (problems.length > 0) return { program: null, problems, toolchain, uses }
  if (run.length === 0) {
    const nothing = { severity: 'error', at: null, code: 'empty', message: 'It says nothing.' }
    return { program: null, problems: [nothing as FormulaProblem], toolchain }
  }
  return {
    program: programOf({ run: [...run, ...op.constant(2)], locals: 1, data }),
    problems: order
      .filter((name) => !(name in uses))
      .map((name) => ({
        severity: 'warning',
        at: null,
        code: 'never-read',
        message: `Nothing is done with ${name}.`,
        unused: name,
      })),
    toolchain,
    uses,
  }
}
