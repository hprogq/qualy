import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// Something opened where the papers of a claim lie: a line that says what it
// is and has what may be done with it, and a sheet under it to read.

const styles = stylex.create({
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 40,
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 9,
    rowGap: 4,
    marginBlockStart: { default: 14, [breakpoints.phone]: 0 },
    paddingInline: { default: 22, [breakpoints.phone]: layout.pageGutter },
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '20px',
  },
  // in the hand the sheet it came up in has said what it is
  name: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    minWidth: 0,
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 'inherit',
    fontWeight: 600,
  },
  note: {
    flexShrink: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    color: tokens.mutedForeground,
  },
  tools: {
    display: 'flex',
    minWidth: 0,
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginInlineStart: 'auto',
  },
  sheet: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    marginBlockStart: 4,
    marginInline: { default: 22, [breakpoints.phone]: 0 },
    overflow: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    borderRadius: { default: '9px 9px 0 0', [breakpoints.phone]: 0 },
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.divider}, 0 12px 26px -14px rgb(0 0 0 / 0.3)`,
  },
})

export function PieceFrame({
  name,
  note,
  tools,
  sheet,
  children,
}: {
  readonly name: string
  /** a few words after its name */
  readonly note?: string | undefined
  readonly tools?: ReactNode
  /** what the page knows the sheet by, besides that it is read and scrolled by the keys */
  readonly sheet?: Readonly<Record<`data-${string}`, string>>
  readonly children: ReactNode
}) {
  return (
    <>
      <div {...stylex.props(styles.bar)}>
        <h3 title={name} {...stylex.props(styles.name)}>
          {name}
        </h3>
        {note !== undefined && note !== '' && <span {...stylex.props(styles.note)}>{note}</span>}
        <div {...stylex.props(styles.tools)}>{tools}</div>
      </div>
      <div data-read="" {...sheet} {...stylex.props(styles.sheet)}>
        {children}
      </div>
    </>
  )
}
