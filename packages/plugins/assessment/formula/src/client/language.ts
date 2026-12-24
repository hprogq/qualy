/**
 * What the plugin of a language brings the page a formula is written on.
 *
 * It registers itself in its browser module's `setup`; the page looks the
 * language of a formula up here and names none. Everything else of it arrives
 * with `load`, when somebody opens a formula.
 */

import type { LanguageRegistration } from 'shiki/core'
import type { languages } from 'monaco-editor/editor'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import {
  failedCompilation,
  foremostProblems,
  type FormulaCompilation,
  type FormulaProblem,
  type FormulaText,
} from '../language/index.ts'
import { workerCalls } from './workers/calls.ts'

export { WorkerUnavailable } from './workers/calls.ts'

export interface FormulaLanguageClient {
  /** the same program the server would make of it; what is wrong is an answer, not a rejection */
  readonly compile: (formula: FormulaText) => Promise<FormulaCompilation>
  /** the shortest formula there is with these parameters, to begin from */
  readonly starter: (parameters: NormalizedInputSchema) => string
  /** what a file of it ends in, without the dot */
  readonly extension: string
  /** how its words are told apart, for reading and for writing */
  readonly grammar: () => Promise<LanguageRegistration>
  readonly editing: languages.LanguageConfiguration
  /** a problem in the reader's language; undefined where the compiler's own words have to do */
  readonly problemWords?: (problem: FormulaProblem, formula: FormulaText) => string | undefined
  /** what a language server says, with the parts of it that are known in the reader's language */
  readonly helpWords?: (markdown: string) => string
}

export interface FormulaLanguageEntry {
  /** both as the language's `FormulaLanguageDeclaration` has them */
  readonly id: string
  readonly name: string
  readonly load: () => Promise<FormulaLanguageClient>
}

const entries = new Map<string, FormulaLanguageEntry>()

export const registerFormulaLanguage = (entry: FormulaLanguageEntry): (() => void) => {
  entries.set(entry.id, entry)
  return () => {
    if (entries.get(entry.id) === entry) entries.delete(entry.id)
  }
}

/** in the order they were registered, which is the assembly's */
export const formulaLanguages = (): readonly FormulaLanguageEntry[] => [...entries.values()]

export const formulaLanguage = (id: string): FormulaLanguageEntry | undefined => entries.get(id)

const COMPILE_WITHIN_MS = 20_000
/** a compiler at rest holds a good hundred megabytes */
const COMPILER_IDLE_MS = 3 * 60_000

/** `compile` for a language whose compiler runs in a worker; see `./language-worker.ts` */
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
