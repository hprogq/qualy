import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { setupPage } from './shape.stylex.ts'

const styles = stylex.create({
  room: {
    boxSizing: 'border-box',
    containerType: 'inline-size',
    containerName: setupPage.name,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    overflowY: { default: 'auto', [breakpoints.phone]: 'visible' },
    // it ends where its words do, and takes no bar along
    overscrollBehaviorY: { default: 'contain', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  measure: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 996,
    marginInline: 'auto',
    paddingBlock: { default: '34px 56px', [breakpoints.phone]: '20px 40px' },
    paddingInline: {
      default: 48,
      [setupPage.middling]: 28,
      [setupPage.narrow]: { default: 28, [breakpoints.phone]: layout.pageGutter },
    },
  },
})

/** what scrolls under the head of a page that is read from its top to its end, held to a measure where it is one column */
export function PageRoom({
  measured = false,
  xstyle,
  children,
}: {
  measured?: boolean
  xstyle?: stylex.StyleXStyles
  children: ReactNode
}) {
  return (
    <div data-slot="setup-room" {...stylex.props(styles.room)}>
      <div {...stylex.props(measured && styles.measure, xstyle)}>{children}</div>
    </div>
  )
}
