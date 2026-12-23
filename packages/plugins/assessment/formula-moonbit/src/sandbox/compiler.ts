import type { FormulaCompilation, FormulaText } from '@qualy/plugin-assessment-formula/language'
import { compileFormula } from '../compiler/index.ts'
import { LIBRARY, freshCompiler, readLibrary } from '../compiler/node.ts'

const library = readLibrary(LIBRARY)

export const compile = (text: FormulaText): FormulaCompilation =>
  compileFormula(freshCompiler(), library, text)
