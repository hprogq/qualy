import type { AnswerTo, LanguageQuestion, TextRange } from '@qualy/sandbox/language'
import { toast } from '@qualy/ui/toast'
import { completionKindOf } from './completion-kinds.ts'
import { monaco } from './monaco-setup.ts'
import * as m from '#messages'

// Help while writing: what could stand here, what this is, where it comes
// from. Each question goes to the server with the whole text and is answered
// or not; nothing is kept open between two of them, and an answer that does
// not come costs a hint and nothing else.

type Ask = LanguageQuestion['ask']
export type Asker = <A extends Ask>(
  source: string,
  question: Extract<LanguageQuestion, { ask: A }>,
) => Promise<AnswerTo<A>['found'] | null>

/** who answers for a text; one that nobody answers for is written without help */
const askers = new WeakMap<monaco.editor.ITextModel, Asker>()

export const answerFor = (model: monaco.editor.ITextModel, ask: Asker): void => {
  askers.set(model, ask)
}

/** as long as the next letter takes to come: a word is asked about once, not letter by letter */
const PAUSE_MS = 150

const placeOf = ({ lineNumber, column }: monaco.IPosition) => ({ line: lineNumber, column })
const rangeOf = ({ line, column, endLine, endColumn }: TextRange): monaco.IRange => ({
  startLineNumber: line,
  startColumn: column,
  endLineNumber: endLine,
  endColumn,
})

/** nothing a language server says is run or drawn as anything but text */
const markdown = (value: string): monaco.IMarkdownString => ({
  value,
  isTrusted: false,
  supportHtml: false,
})

/** the question put, unless the text or the reader has gone on meanwhile */
const asked = async <A extends Ask>(
  model: monaco.editor.ITextModel,
  question: Extract<LanguageQuestion, { ask: A }>,
  token: monaco.CancellationToken,
): Promise<AnswerTo<A>['found'] | null> => {
  const ask = askers.get(model)
  if (ask === undefined || token.isCancellationRequested) return null
  const version = model.getVersionId()
  const found = await ask(model.getValue(), question)
  return token.isCancellationRequested || model.isDisposed() || model.getVersionId() !== version
    ? null
    : found
}

/** teaches Monaco to ask about texts of a language; `words` puts what is said in the reader's */
export const registerLanguageHelp = (
  language: string,
  words: (said: string) => string = (said) => said,
): void => {
  monaco.languages.registerCompletionItemProvider(language, {
    triggerCharacters: ['.'],
    provideCompletionItems: async (model, position, _context, token) => {
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
      const found = await asked(model, { ask: 'complete', at: placeOf(position) }, token)
      if (found === null) return null
      const { startColumn } = model.getWordUntilPosition(position)
      const word = {
        startLineNumber: position.lineNumber,
        startColumn,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      }
      return {
        suggestions: found.map((one) => ({
          label: one.label,
          kind: completionKindOf(one.kind),
          insertText: one.text ?? one.label,
          range: one.range === undefined ? word : rangeOf(one.range),
          ...(one.snippet === undefined
            ? {}
            : { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet }),
          ...(one.detail === undefined ? {} : { detail: one.detail }),
          ...(one.words === undefined ? {} : { documentation: markdown(words(one.words)) }),
          ...(one.sort === undefined ? {} : { sortText: one.sort }),
        })),
      }
    },
  })

  monaco.languages.registerHoverProvider(language, {
    provideHover: async (model, position, token) => {
      const found = await asked(model, { ask: 'explain', at: placeOf(position) }, token)
      return found === null
        ? null
        : { contents: [markdown(words(found.words))], range: rangeOf(found.range) }
    },
  })

  monaco.languages.registerSignatureHelpProvider(language, {
    signatureHelpTriggerCharacters: ['(', ','],
    provideSignatureHelp: async (model, position, token) => {
      const found = await asked(model, { ask: 'signature', at: placeOf(position) }, token)
      if (found === null) return null
      return {
        value: {
          signatures: [
            {
              label: found.label,
              parameters: found.parameters.map(([from, to]) => ({ label: [from, to] })),
              ...(found.words === undefined ? {} : { documentation: markdown(words(found.words)) }),
            },
          ],
          activeSignature: 0,
          activeParameter: found.active,
        },
        dispose: () => {},
      }
    },
  })

  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition: async (model, position, token) => {
      const found = await asked(model, { ask: 'define', at: placeOf(position) }, token)
      return found === null ? null : { uri: model.uri, range: rangeOf(found) }
    },
  })

  monaco.languages.registerRenameProvider(language, {
    provideRenameEdits: async (model, position, to, token) => {
      const found = await asked(model, { ask: 'rename', at: placeOf(position), to }, token)
      if (found === null) return { edits: [], rejectReason: m.editor_renameElsewhere() }
      return {
        edits: found.map(({ range, text }) => ({
          resource: model.uri,
          versionId: model.getVersionId(),
          textEdit: { range: rangeOf(range), text },
        })),
      }
    },
  })

  monaco.languages.registerDocumentFormattingEditProvider(language, {
    provideDocumentFormattingEdits: async (model, _options, token) => {
      const text = await asked(model, { ask: 'format' }, token)
      // it was pressed for, so that nothing came of it is said
      if (text === null) toast.info(m.editor_formatFailed())
      return text === null ? [] : [{ range: model.getFullModelRange(), text }]
    },
  })
}
