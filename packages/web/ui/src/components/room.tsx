'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

// The room that is left in a column, for what lays itself out by it: a rule
// about its width or its height (`@container (max-height: ...)`) asks this box.
//
// What stands in it stands out of the flow. A box that grows in a column is
// measured without a height before it gets one, each time anything on the page
// is laid out, and a rule about its height then does not hold and holds in
// turn: whatever comes in with a motion began that again on every frame, and
// kept the page being laid out by it, for ever.

const styles = stylex.create({
  place: {
    position: 'relative',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
  room: {
    containerType: 'size',
    position: 'absolute',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehavior: 'none',
  },
})

export function Room({
  children,
  xstyle,
  ...marks
}: {
  children: ReactNode
  /** a name to be asked by, where a rule may not mean the nearest one */
  xstyle?: StyleXStyles
  'data-testid'?: string
}) {
  return (
    <div {...stylex.props(styles.place)}>
      <div data-slot="room" {...marks} {...stylex.props(styles.room, xstyle)}>
        {children}
      </div>
    </div>
  )
}
