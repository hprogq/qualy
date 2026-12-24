/**
 * The languages this page's assembly has, and what each brings it.
 *
 * Read by every page as it starts, because that is when plugins say what they
 * have; so nothing stands here but the list.
 */

import type { LanguageRegistration } from 'shiki/core'
import type { languages } from 'monaco-editor/editor'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaCompilation, FormulaProblem, FormulaText } from '../../language/index.ts'

export interface FormulaLanguageClient {
  /** the same program the server would make of it; what is wrong is an answer, not a rejection */
  readonly compile: (formula: FormulaText) => Promise<FormulaCompilation>
  /**
   * The shortest formula there is with these parameters, to begin from; one
   * that is only told a number is worth that number.
   */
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
