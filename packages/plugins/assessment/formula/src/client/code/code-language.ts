import type { FormulaLanguageClient } from '../language/index.ts'
import { colouringOf } from './colouring.ts'
import { registerLanguageHelp } from './language-help.ts'
import { monaco } from './monaco-setup.ts'

/** what a source is written in, as far as the page has it by now */
export interface CodeLanguage {
  readonly id: string
  readonly client: FormulaLanguageClient | null
}

const taught = new Set<string>()

/** the language to open a text in: its own once its plugin has arrived, and plain until then */
export const languageOf = ({ id, client }: CodeLanguage): string => {
  if (client === null) return 'plaintext'
  if (!taught.has(id)) {
    taught.add(id)
    monaco.languages.register({ id })
    monaco.languages.setLanguageConfiguration(id, client.editing)
    monaco.languages.setTokensProvider(id, colouringOf(client))
    registerLanguageHelp(id, client.helpWords)
  }
  return id
}
