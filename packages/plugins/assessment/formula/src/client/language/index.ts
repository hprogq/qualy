/**
 * What the plugin of a language brings the page a formula is written on.
 *
 * It registers itself in its browser module's `setup`; the page looks the
 * language of a formula up here and names none. Everything else of it arrives
 * with `load`, when somebody opens a formula.
 */

export {
  formulaLanguage,
  formulaLanguages,
  registerFormulaLanguage,
  type FormulaLanguageClient,
  type FormulaLanguageEntry,
} from './registry.ts'
export { compilerIn } from './compiler.ts'
export { WorkerUnavailable } from './worker-calls.ts'
