/**
 * One editable or frozen formula source, apart from whatever draws it.
 *
 * A session is a Monaco model: the text and its undo history. Views come and
 * go over it - a phone tab hidden and shown again, a look at a publication and
 * back, a window crossing the phone width. None of those may cost the person
 * their undo history, so the model is not the view's; it ends with the page's
 * editor lease (see editor-lease.ts).
 */

import type { FormulaPlace } from '../../language/index.ts'
import { languageOf, type CodeLanguage } from './code-language.ts'
import { whenEditorLeaseEnds } from './editor-lease.ts'
import { answerFor, type Asker } from './language-help.ts'
import { monaco } from './monaco-setup.ts'

export interface SourceProblem {
  readonly severity: 'error' | 'warning'
  readonly at: FormulaPlace | null
  readonly words: string
}

export interface EditorSession {
  readonly model: monaco.editor.ITextModel
  /** where edits are reported; the view drawing the model sets it */
  onChange: ((value: string) => void) | null
  /** the cursor and scroll the last view left, for the next one to take up */
  viewState: monaco.editor.ICodeEditorViewState | null
  /** a place somebody asked to see while nothing drew the text */
  wanted: monaco.IPosition | null
  /** the language arrives after the text does */
  readonly speak: (language: CodeLanguage, ask: Asker) => void
  /** the whole text replaced as ONE undoable step, never a reset of the history */
  readonly replace: (value: string) => void
  /** what the compiler says, under the words it says it about */
  readonly mark: (problems: readonly SourceProblem[]) => void
  readonly dispose: () => void
}

export interface EditorSessionOptions {
  /** unique on the page; a second request for the key gets the same session */
  readonly key: string
  /** the lease the session ends with */
  readonly lease: string
  /** the text a NEW session starts from; an existing one keeps its own */
  readonly value: string
}

const sessions = new Map<string, EditorSession>()

const createSession = ({ key, lease, value }: EditorSessionOptions): EditorSession => {
  const model = monaco.editor.createModel(
    value,
    'plaintext',
    monaco.Uri.from({ scheme: 'qualy-formula', path: `/${key}` }),
  )
  // an empty text takes the line ends of the system it is opened on
  if (!value.includes('\r')) model.setEOL(monaco.editor.EndOfLineSequence.LF)
  const listener = model.onDidChangeContent(() => session.onChange?.(model.getValue()))

  const session: EditorSession = {
    model,
    onChange: null,
    viewState: null,
    wanted: null,
    speak: (language, ask) => {
      monaco.editor.setModelLanguage(model, languageOf(language))
      answerFor(model, ask)
    },
    replace: (next) => {
      if (model.isDisposed() || model.getValue() === next) return
      model.pushStackElement()
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text: next }], () => null)
      model.pushStackElement()
    },
    mark: (problems) =>
      monaco.editor.setModelMarkers(
        model,
        'formula',
        problems.flatMap(({ severity, at, words }) =>
          at === null
            ? []
            : [
                {
                  severity:
                    severity === 'error'
                      ? monaco.MarkerSeverity.Error
                      : monaco.MarkerSeverity.Warning,
                  startLineNumber: at.line,
                  startColumn: at.column,
                  endLineNumber: at.endLine,
                  endColumn: at.endColumn,
                  message: words,
                },
              ],
        ),
      ),
    dispose: () => {
      stopWaiting()
      listener.dispose()
      // what is marked is kept by the address and would outlive the text
      session.mark([])
      model.dispose()
      if (sessions.get(key) === session) sessions.delete(key)
    },
  }
  const stopWaiting = whenEditorLeaseEnds(lease, session.dispose)
  return session
}

/** the session under a key, begun from `value` if there is none yet */
export const editorSession = (options: EditorSessionOptions): EditorSession => {
  const existing = sessions.get(options.key)
  if (existing !== undefined) return existing
  const created = createSession(options)
  sessions.set(options.key, created)
  return created
}

export const showPlace = (
  editor: monaco.editor.IStandaloneCodeEditor,
  place: monaco.IPosition,
): void => {
  editor.setPosition(place)
  editor.revealPositionInCenter(place)
  editor.focus()
}

/**
 * Puts the caret on a place of a session's text and scrolls it into view: at
 * once where an editor draws it, and otherwise as soon as one does.
 */
export const revealInSession = (key: string, line: number, column: number): void => {
  const session = sessions.get(key)
  if (session === undefined) return
  const place = { lineNumber: line, column }
  const editor = monaco.editor
    .getEditors()
    .find((one): one is monaco.editor.IStandaloneCodeEditor => one.getModel() === session.model)
  if (editor === undefined) session.wanted = place
  else showPlace(editor, place)
}
