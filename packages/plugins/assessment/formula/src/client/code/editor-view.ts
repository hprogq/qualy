import { useEffect, useRef, useState, type RefObject } from 'react'
import type { CodeLanguage } from './code-language.ts'
import { showPlace, type EditorSession } from './editor-session.ts'
import { monaco } from './monaco-setup.ts'

export const EDITOR_OPTIONS = {
  automaticLayout: true,
  minimap: { enabled: false },
  // Off, because it has nothing to sit on. The editor's own background is
  // transparent on purpose - the product draws the pane and its colour
  // shows through - and the stacked-scope strip takes its background from
  // that same colour, so it drew the enclosing braces straight over the
  // code under them. Turning it back on means giving the strip an opaque
  // colour of its own first (`editorStickyScroll.background`), which the
  // theme cannot state while it is following a CSS variable.
  stickyScroll: { enabled: false },
  // the page owns the wheel once the editor has nothing left to scroll;
  // without this the editor pins the page under the cursor
  scrollbar: {
    alwaysConsumeMouseWheel: false,
    useShadows: false,
    verticalScrollbarSize: 10,
    horizontalScrollbarSize: 10,
  },
  overviewRulerLanes: 0,
  overviewRulerBorder: false,
  hideCursorInOverviewRuler: true,
  renderLineHighlight: 'none',
  // The lines stand where `CodeLines` puts them while this is on its way: the
  // numbers in a gutter of the same width, the text as far from the edge and
  // from the head, in the same face and at the same height.
  fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace',
  fontSize: 13,
  lineHeight: 22,
  fontLigatures: false,
  tabSize: 2,
  padding: { top: 12, bottom: 20 },
  glyphMargin: false,
  lineNumbersMinChars: 5,
  // with the sixteen the marks for folding take
  lineDecorationsWidth: 7,
  scrollBeyondLastLine: false,
  // dots for every space that is selected say nothing to whoever writes a formula
  renderWhitespace: 'none',
  // by its whole name: it is a setting of the texts, which the editor only passes on
  'bracketPairColorization.enabled': false,
  fixedOverflowWidgets: true,
} as const

/**
 * Draws a session's model in a container for as long as it is mounted; the
 * session itself outlives it. Returns the session once it exists.
 */
export const useSessionView = (
  containerRef: RefObject<HTMLDivElement | null>,
  open: () => EditorSession,
  key: string,
  editorOptions: monaco.editor.IStandaloneEditorConstructionOptions,
) => {
  const [session, setSession] = useState<EditorSession | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  const optionsRef = useRef(editorOptions)
  optionsRef.current = editorOptions

  useEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const opened = openRef.current()
    setSession(opened)
    const editor = monaco.editor.create(container, {
      ...EDITOR_OPTIONS,
      // Anything smaller on a touch screen makes iOS Safari zoom the page the
      // moment the editor takes the focus, and the page never comes back.
      ...(window.matchMedia('(pointer: coarse)').matches ? { fontSize: 16, lineHeight: 26 } : {}),
      ...optionsRef.current,
      model: opened.model,
    })
    // a key of the editor's own to bring up a keyboard, over the text; on a
    // phone a press into the text does
    editor.getContribution('editor.contrib.iPadShowKeyboard')?.dispose()
    if (opened.viewState !== null) editor.restoreViewState(opened.viewState)
    if (opened.wanted !== null) showPlace(editor, opened.wanted)
    opened.wanted = null
    editorRef.current = editor
    return () => {
      opened.viewState = editor.saveViewState()
      editor.dispose()
      editorRef.current = null
    }
    // the view belongs to one session; everything else flows through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { session, editorRef }
}

/** the language of a source and who answers questions about it, as either arrives */
export const useSpeaking = (
  session: EditorSession | null,
  { id, client }: CodeLanguage,
  ask: Parameters<EditorSession['speak']>[1],
): void => {
  const asker = useRef(ask)
  asker.current = ask
  useEffect(() => {
    session?.speak({ id, client }, (source, question) => asker.current(source, question))
  }, [session, id, client])
}
