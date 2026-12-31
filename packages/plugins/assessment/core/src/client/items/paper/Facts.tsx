import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// What there is to know of something in one line under its name, its parts told
// apart by a hair. Where they do not fit, the line goes on under itself, and
// the hair before whichever comes first there is cut off.

const styles = stylex.create({
  line: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: 4,
    marginInlineStart: -15,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    clipPath: 'inset(0 0 0 15px)',
  },
  fact: {
    position: 'relative',
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    paddingInlineStart: 15,
    paddingInlineEnd: 14,
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineStart: 0,
      insetBlock: 4,
      width: 1,
      backgroundColor: tokens.border,
    },
  },
  due: { color: tokens.warningForeground },
  value: {
    marginInlineStart: 6,
    fontWeight: 600,
    color: tokens.foreground,
    fontVariantNumeric: 'tabular-nums',
  },
  end: { display: 'inline-flex', marginInlineStart: -8 },
})

export function Facts({
  children,
  end,
  xstyle,
}: {
  children: ReactNode
  /** a key after the last of them */
  end?: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <div {...stylex.props(styles.line, xstyle)}>
      {children}
      {end !== undefined && <span {...stylex.props(styles.end)}>{end}</span>}
    </div>
  )
}

export function Fact({
  name,
  due = false,
  title,
  children,
}: {
  /** what the figure after it is of */
  name?: string
  due?: boolean
  title?: string
  children?: ReactNode
}) {
  return (
    <span title={title} {...stylex.props(styles.fact, due && styles.due)}>
      {name === undefined ? (
        children
      ) : (
        <>
          {name}
          <span {...stylex.props(styles.value)}>{children}</span>
        </>
      )}
    </span>
  )
}
