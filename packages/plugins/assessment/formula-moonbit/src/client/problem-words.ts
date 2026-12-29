/**
 * What is wrong with a formula.
 *
 * What the compiler finds is said in the compiler's own words: they are what
 * its documentation explains and what everybody who writes the language knows
 * a mistake by. Only what this plugin finds beside it, in what is its own, is
 * said here in the reader's language.
 */

import type { FormulaProblem, FormulaText } from '@qualy/plugin-assessment-formula/language'
import * as m from '#messages'

/** what stands at the problem's place, when that is within one line */
const writtenAt = ({ at }: FormulaProblem, source: string): string => {
  if (at === null || at.line !== at.endLine) return ''
  const line = source.split(/\r\n|\r|\n/)[at.line - 1] ?? ''
  return line.slice(at.column - 1, at.endColumn - 1)
}

/** by the codes in `../compiler/problems.ts`; the compiler's own are numbers */
const WORDS: Readonly<Record<string, (problem: FormulaProblem, formula: FormulaText) => string>> = {
  entry: () => m.problem_entry(),
  outside: () => m.problem_outside(),
  instruction: () => m.problem_instruction(),
  float: () => m.problem_float(),
  number: (problem, { source }) => m.problem_number({ written: writtenAt(problem, source) }),
  date: (problem, { source }) => m.problem_date({ written: writtenAt(problem, source) }),
  'parameter-unused': ({ unused = '' }, { parameters }) =>
    m.problem_parameterUnused({ parameter: parameters.properties[unused]?.title ?? unused }),
}

export const problemWords = (problem: FormulaProblem, formula: FormulaText): string | undefined =>
  WORDS[problem.code]?.(problem, formula)
