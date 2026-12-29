import { type ComponentProps, useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PaperSide } from './Bar.tsx'
import { FlowLines } from './FlowLines.tsx'
import { SubBar, SubName } from './text/TextBar.tsx'
import * as m from '#messages'

// A file that has no pages beside its clauses, with the paragraphs that are
// spoken of there marked.

const styles = stylex.create({
  stack: { boxSizing: 'border-box', minHeight: '100%', padding: '18px 22px 40px' },
  file: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

export function FlowPaper(flow: ComponentProps<typeof FlowLines>) {
  const scroll = useRef<HTMLDivElement | null>(null)
  const first = flow.chosen?.[0]
  useEffect(() => {
    if (first === undefined) return
    const line = scroll.current?.querySelector(`[data-line="${CSS.escape(first)}"]`)
    line?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [first])
  return (
    <PaperSide
      ref={scroll}
      bar={
        <SubBar>
          <SubName>{m.paper_title()}</SubName>
          <span {...stylex.props(styles.file)}>{flow.content.edition.fileName}</span>
        </SubBar>
      }
    >
      <div {...stylex.props(styles.stack)}>
        <FlowLines {...flow} />
      </div>
    </PaperSide>
  )
}
