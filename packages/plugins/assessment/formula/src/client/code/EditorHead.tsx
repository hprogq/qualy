import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { CodeXmlIcon } from 'lucide-react'
import { editorStyles } from './editor-styles.ts'

/** what an editor's pane is called, and what can be done with it */
export function EditorHead({
  label,
  children,
}: {
  readonly label: string
  readonly children?: ReactNode
}) {
  return (
    <div {...stylex.props(editorStyles.head)}>
      <span {...stylex.props(editorStyles.labelIcon)}>
        <CodeXmlIcon size={14} aria-hidden />
      </span>
      <span {...stylex.props(editorStyles.label)}>{label}</span>
      {children}
    </div>
  )
}
