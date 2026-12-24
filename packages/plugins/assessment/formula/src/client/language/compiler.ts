import {
  failedCompilation,
  foremostProblems,
  type FormulaCompilation,
  type FormulaText,
} from '../../language/index.ts'
import type { FormulaLanguageClient } from './registry.ts'
import { workerCalls } from './worker-calls.ts'

const COMPILE_WITHIN_MS = 20_000
/** a compiler at rest holds a good hundred megabytes */
const COMPILER_IDLE_MS = 3 * 60_000

/** `compile` for a language whose compiler runs in a worker; see `./worker.ts` */
export const compilerIn = (open: () => Worker): FormulaLanguageClient['compile'] => {
  const ask = workerCalls<FormulaText, FormulaCompilation>(open, {
    withinMs: COMPILE_WITHIN_MS,
    idleMs: COMPILER_IDLE_MS,
  })
  return async ({ source, parameters }) => {
    const asked = await ask({ source, parameters })
    if ('failed' in asked) return failedCompilation(asked.failed)
    return { ...asked.answer, problems: foremostProblems(asked.answer.problems) }
  }
}
