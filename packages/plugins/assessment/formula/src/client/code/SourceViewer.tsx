import * as stylex from '@stylexjs/stylex'
import { useRef } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { CodeLanguage } from './code-language.ts'
import { EditorHead } from './EditorHead.tsx'
import { editorStyles } from './editor-styles.ts'
import { useSessionView, useSpeaking } from './editor-view.ts'
import { editorSession } from './editor-session.ts'
import type { Asker } from './language-help.ts'
import * as m from '#messages'

const styles = stylex.create({
  readOnly: {
    flexShrink: 0,
    paddingInline: 6,
    height: 18,
    display: 'inline-flex',
    alignItems: 'center',
    borderRadius: 4,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
})

export interface SourceViewerProps {
  /** the page's editor lease */
  readonly lease: string
  /** which frozen source, unique on the page: `release-3`, `revision-18` */
  readonly name: string
  readonly language: CodeLanguage
  readonly source: string
  readonly label: string
  readonly ask: Asker
  readonly 'data-testid'?: string
}

/** a frozen source in Monaco: nothing in it can be changed, and what it means can be asked */
export function SourceViewer(props: SourceViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const key = `${props.lease}/${props.name}`
  const { session } = useSessionView(
    containerRef,
    () => editorSession({ key, lease: props.lease, value: props.source }),
    key,
    { readOnly: true, domReadOnly: true, ariaLabel: props.label },
  )
  useSpeaking(session, props.language, props.ask)
  return (
    <div {...stylex.props(editorStyles.frame)}>
      <EditorHead label={props.label}>
        <span {...stylex.props(styles.readOnly)}>{m.history_readOnly()}</span>
      </EditorHead>
      <div
        ref={containerRef}
        {...stylex.props(editorStyles.editor)}
        data-testid={props['data-testid'] ?? 'formula-source-viewer'}
      />
    </div>
  )
}
