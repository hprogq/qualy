import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { questionSheet } from './shape.stylex.ts'
import * as m from '#messages'

// How the page of one question is laid out: what it is at the left, the way it
// goes and how it stands at the right, each scrolling in its own place; one
// under the other where there is no room for both.

const styles = stylex.create({
  // two lines of a long name before it is cut
  title: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    lineHeight: '32px',
    paddingBlock: 2,
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  },
  room: {
    containerType: 'inline-size',
    containerName: questionSheet.name,
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  split: {
    display: 'grid',
    minHeight: 0,
    flexGrow: 1,
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 316px',
      [questionSheet.middling]: 'minmax(0, 1fr) 280px',
      [questionSheet.narrow]: 'minmax(0, 1fr)',
    },
    gridTemplateRows: { default: 'minmax(0, 1fr)', [questionSheet.narrow]: 'none' },
    alignContent: { default: null, [questionSheet.narrow]: 'start' },
    overflowY: { default: 'visible', [questionSheet.narrow]: 'auto' },
  },
  main: {
    minWidth: 0,
    paddingBlock: { default: '26px 56px', [questionSheet.narrow]: '22px 34px' },
    paddingInline: {
      default: 28,
      [questionSheet.middling]: 28,
      [questionSheet.narrow]: 24,
    },
    overflowY: { default: 'auto', [questionSheet.narrow]: 'visible' },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  side: {
    minWidth: 0,
    paddingBlock: { default: '26px 40px', [questionSheet.narrow]: '24px 44px' },
    paddingInline: { default: 24, [questionSheet.middling]: 20, [questionSheet.narrow]: 24 },
    borderInlineStartWidth: { default: 1, [questionSheet.narrow]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    borderBlockStartWidth: { default: 0, [questionSheet.narrow]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    overflowY: { default: 'auto', [questionSheet.narrow]: 'visible' },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    backgroundColor: tokens.surfaceInset,
  },
})

export function SheetName({ children }: { children: string }) {
  return (
    <span title={children} {...stylex.props(styles.title)}>
      {children}
    </span>
  )
}

export function SheetSplit({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div {...stylex.props(styles.room)}>
      <div {...stylex.props(styles.split)}>
        <div tabIndex={-1} data-testid="question-body" {...stylex.props(styles.main)}>
          {children}
        </div>
        <aside aria-label={m.question_aside()} {...stylex.props(styles.side)}>
          {side}
        </aside>
      </div>
    </div>
  )
}
