/**
 * The draft's source in Monaco, over an editor session (editor-session.ts).
 *
 * Strictly semi-controlled against React state. The model is the editing
 * buffer, never the persistence authority; ordinary rerenders never write to
 * it, and only a moved `seed` - a real adoption from outside (a restore,
 * loading the example, discarding local edits) - replaces its text, as one
 * undoable step. Inferring that from a difference between the two was a real
 * bug: an IME composition emits several model changes per keystroke, React's
 * echo lags the model, and the guess wrote a stale value back in the middle of
 * a word - moving the cursor and losing the undo history.
 */

import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { FormulaPlace } from '../../language/index.ts'
import type { CodeLanguage } from './code-language.ts'
import { useSessionView, useSpeaking } from './editor-view.ts'
import { editorSession, type SourceProblem } from './editor-session.ts'
import { sayFindKeys } from './find-keys.ts'
import type { Asker } from './language-help.ts'

const styles = stylex.create({
  editor: {
    minHeight: 0,
    flexGrow: 1,
    overflow: 'hidden',
    // the measures of whatever the editor puts over the page, as the page's own menus have them
    '--vscode-cornerRadius-small': '5px',
    '--vscode-cornerRadius-medium': '7px',
    '--vscode-cornerRadius-large': '12px',
    '--vscode-strokeThickness': '0px',
    '--vscode-shadow-lg': tokens.elevation3,
  },
})

export interface CodeEditorProps {
  /** the page's editor lease, which the text and its undo history live as long as */
  readonly lease: string
  readonly language: CodeLanguage
  readonly value: string
  readonly onChange: (value: string) => void
  /** increment it and the buffer adopts `value`; otherwise the buffer is the authority */
  readonly seed: number
  readonly readOnly: boolean
  readonly label: string
  readonly problems: readonly SourceProblem[]
  /** places pointed out from elsewhere on the page */
  readonly lit: readonly FormulaPlace[]
  /** answers a question about the text, or does not */
  readonly ask: Asker
}

export function CodeEditor(props: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const onChangeRef = useRef(props.onChange)
  onChangeRef.current = props.onChange
  const valueRef = useRef(props.value)
  valueRef.current = props.value

  const { session, editorRef } = useSessionView(
    containerRef,
    () => {
      const opened = editorSession({
        key: `${props.lease}/draft`,
        lease: props.lease,
        value: valueRef.current,
      })
      // it may have moved while nothing drew it
      opened.replace(valueRef.current)
      opened.onChange = (value) => onChangeRef.current(value)
      return opened
    },
    props.lease,
    { readOnly: props.readOnly, ariaLabel: props.label },
  )
  useSpeaking(session, props.language, props.ask)
  useEffect(
    () => (containerRef.current === null ? undefined : sayFindKeys(containerRef.current)),
    [],
  )

  // only a seed that moved writes to the text; that a session was opened says
  // nothing about what has been typed into it since
  const adopted = useRef(props.seed)
  useEffect(() => {
    if (session === null || adopted.current === props.seed) return
    adopted.current = props.seed
    session.replace(valueRef.current)
  }, [props.seed, session])

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: props.readOnly })
  }, [props.readOnly, editorRef, session])

  useEffect(() => session?.mark(props.problems), [session, props.problems])
  useEffect(() => session?.light(props.lit), [session, props.lit])

  // The menu of the editor hangs beside it in here and not inside it, in a
  // tree of its own, and has the theme's colours only from a parent of this name.
  const { className } = stylex.props(styles.editor)
  return (
    <div
      ref={containerRef}
      className={`monaco-component ${className ?? ''}`}
      data-testid="formula-code-editor"
    />
  )
}
