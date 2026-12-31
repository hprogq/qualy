import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { createPortal } from 'react-dom'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Carried, Carry } from './use-carry.ts'
import { carryProps, overLine } from './carry-props.ts'

// A line of the paper that can be taken up, and be laid beside or into: a
// rule where what is carried would lie, a ground of its own where it would go
// in. What is carried goes with the pointer under its name.

const styles = stylex.create({
  line: { position: 'relative' },
  takes: { userSelect: 'none' },
  held: {
    position: 'fixed',
    zIndex: 400,
    insetBlockStart: 0,
    insetInlineStart: 0,
    maxWidth: 280,
    marginBlockStart: 14,
    marginInlineStart: 12,
    paddingBlock: 6,
    paddingInline: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 9,
    backgroundColor: tokens.surfaceElevated,
    boxShadow: tokens.elevation2,
    fontSize: 13.5,
    lineHeight: '20px',
    fontWeight: 500,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
  },
})

export function CarryLine({
  carry,
  of,
  name,
  stays = false,
  children,
  xstyle,
}: {
  /** none where nothing may be moved */
  carry: Carry | undefined
  of: Carried
  name: string
  stays?: boolean
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <div
      {...carryProps(carry, of, name, stays)}
      {...stylex.props(
        styles.line,
        carry !== undefined && !stays && styles.takes,
        carry !== undefined && overLine(carry, of),
        xstyle,
      )}
    >
      {children}
    </div>
  )
}

/** what is carried, beside the pointer */
export function Held({ carry: { held } }: { carry: Carry }) {
  if (held === null) return null
  return createPortal(
    <div
      aria-hidden
      data-testid="carried"
      {...stylex.props(styles.held)}
      style={{ transform: `translate(${String(held.x)}px, ${String(held.y)}px)` }}
    >
      {held.name}
    </div>,
    document.body,
  )
}
