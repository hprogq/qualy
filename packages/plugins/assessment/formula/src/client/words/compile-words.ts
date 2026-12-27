import { COMPILER_FAILED, type FormulaProblem, type FormulaText } from '../../language/index.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import * as m from '#messages'

/**
 * What was found, as it is said: the compiler's own words, with the number its
 * documentation has for it, and in the reader's language what somebody else
 * found - the plugin of the language, or this one, of a compiler that gave up.
 */
export const problemWords = (
  problem: FormulaProblem,
  formula: FormulaText,
  language: FormulaLanguageClient | null,
): { readonly words: string; readonly code?: string } => {
  if (problem.code === COMPILER_FAILED.overrun.code) return { words: m.compile_overrun() }
  if (problem.code === COMPILER_FAILED.broke.code) return { words: m.compile_broke() }
  const words = language?.problemWords?.(problem, formula)
  return words === undefined ? { words: problem.message, code: problem.code } : { words }
}

export const isError = (problem: FormulaProblem): boolean => problem.severity === 'error'
