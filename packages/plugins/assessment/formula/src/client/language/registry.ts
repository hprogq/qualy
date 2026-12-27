/**
 * The languages this page's assembly has, and what each brings it.
 *
 * Read by every page as it starts, because that is when plugins say what they
 * have; so nothing stands here but the list.
 */

import type { LanguageRegistration } from 'shiki/core'
import type { languages } from 'monaco-editor/editor'
import type { FormulaCompilation, FormulaProblem, FormulaText } from '../../language/index.ts'

export interface FormulaLanguageClient {
  /** the same program the server would make of it; what is wrong is an answer, not a rejection */
  readonly compile: (formula: FormulaText) => Promise<FormulaCompilation>
  /** what a formula is begun with where its author wants nothing else: the one thing every one has to have */
  readonly bare: string
  /** the rule of `DEMONSTRATION`, for somebody to read and to make their own */
  readonly demonstration: () => string
  /** what a file of it ends in, without the dot */
  readonly extension: string
  /** how its words are told apart, for reading and for writing */
  readonly grammar: () => Promise<LanguageRegistration>
  readonly editing: languages.LanguageConfiguration
  /** how `source` says one of its parameters, for a page that writes it in; left out where it has no one way */
  readonly given?: (parameter: string, source: string) => string
  /** the source with one of its parameters called otherwise, wherever it reads it */
  readonly renamed?: (formula: FormulaText, was: string, name: string) => string
  /**
   * A problem the plugin itself finds, in the reader's language; undefined for
   * the compiler's, which are said in the compiler's own words.
   */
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
