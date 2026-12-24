/** The inside of the worker a language has its compiler in; see `compilerIn`. */

import type { FormulaCompilation, FormulaText } from '../language/index.ts'
import { answerCalls } from './workers/answer.ts'

export const serveCompiler = (
  load: () => Promise<(formula: FormulaText) => FormulaCompilation>,
): void => answerCalls(load)
