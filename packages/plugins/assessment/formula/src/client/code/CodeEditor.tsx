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
import { useEffect, useRef, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { AlignLeftIcon, CheckIcon } from 'lucide-react'
import type { CodeLanguage } from './code-language.ts'
import { EditorHead } from './EditorHead.tsx'
import { editorStyles } from './editor-styles.ts'
import { useSessionView, useSpeaking } from './editor-view.ts'
import { editorSession, type SourceProblem } from './editor-session.ts'
import type { Asker } from './language-help.ts'
import * as m from '#messages'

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
  /** answers a question about the text, or does not */
  readonly ask: Asker
}

/** how long the key says that the code was laid out, which may have changed nothing to see */
const DONE_MS = 1_200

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

  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(false), DONE_MS)
    return () => clearTimeout(timer)
  }, [done])
  const layOut = async () => {
    const editor = editorRef.current
    if (editor === null) return
    editor.focus()
    await editor.getAction('editor.action.formatDocument')?.run()
    setDone(true)
  }

  return (
    <div {...stylex.props(editorStyles.frame)}>
      <EditorHead label={props.label}>
        <span {...stylex.props(editorStyles.spring)} />
        {props.readOnly ? null : (
          <Button
            variant="ghost"
            size="xs"
            data-testid="formula-format"
            data-done={done ? true : undefined}
            title={m.editor_formatCodeHint()}
            disabled={session === null || props.language.client === null}
            onClick={() => void layOut()}
          >
            {done ? <CheckIcon aria-hidden /> : <AlignLeftIcon aria-hidden />}
            {m.editor_formatCode()}
          </Button>
        )}
      </EditorHead>
      <div
        ref={containerRef}
        {...stylex.props(editorStyles.editor)}
        data-testid="formula-code-editor"
      />
    </div>
  )
}
