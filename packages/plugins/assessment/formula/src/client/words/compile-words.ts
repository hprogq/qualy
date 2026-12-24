import { COMPILER_FAILED, type FormulaProblem, type FormulaText } from '../../language/index.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import * as m from '#messages'

/**
 * What the compiler found, in the reader's language where the plugin of the
 * language knows it. Only what it says of itself, when it gave up, is said
 * here: that is the same whatever a formula is written in.
 */
export const problemWords = (
  problem: FormulaProblem,
  formula: FormulaText,
  language: FormulaLanguageClient | null,
): string => {
  if (problem.code === COMPILER_FAILED.overrun.code) return m.compile_overrun()
  if (problem.code === COMPILER_FAILED.broke.code) return m.compile_broke()
  return language?.problemWords?.(problem, formula) ?? problem.message
}

export const isError = (problem: FormulaProblem): boolean => problem.severity === 'error'
