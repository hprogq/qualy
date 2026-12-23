import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { paperPage } from './page-shape.stylex.ts'
import * as m from '#messages'

// The one line over a round's paper: what the page is, how many questions it
// has, the ways to find one and the ways to make one.
//
// The rail already says which section this is and the bar above it which
// round, so a band saying it again only pushed the paper down. Where the
// line is too short, finding goes under it and making something stays at its
// end.

const styles = stylex.create({
  root: {
    display: 'flex',
    minHeight: 36,
    flexWrap: { default: 'nowrap', [paperPage.narrow]: 'wrap' },
    alignItems: 'center',
    columnGap: 8,
    rowGap: 10,
  },
  title: {
    margin: 0,
    flexShrink: 0,
    fontSize: { default: 18, [paperPage.narrow]: 17 },
    lineHeight: '1.5rem',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    whiteSpace: 'nowrap',
  },
  count: {
    minWidth: 0,
    marginInlineStart: 4,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  finding: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: '0%', [paperPage.narrow]: '100%' },
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    order: { default: null, [paperPage.narrow]: 1 },
  },
  making: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    marginInlineStart: 'auto',
  },
})

export function StructureHead({
  count,
  finding,
  children,
}: {
  /** how many questions there are, or how many answer what was asked */
  count?: ReactNode
  /** the ways to find one */
  finding?: ReactNode
  /** the ways to make one */
  children?: ReactNode
}) {
  return (
    <header {...stylex.props(styles.root)} data-testid="structure-head">
      <h1 {...stylex.props(styles.title)}>{m.items_tab()}</h1>
      {count !== undefined && (
        <span {...stylex.props(styles.count)} data-testid="structure-count">
          {count}
        </span>
      )}
      {finding !== undefined && <div {...stylex.props(styles.finding)}>{finding}</div>}
      {children !== undefined && <div {...stylex.props(styles.making)}>{children}</div>}
    </header>
  )
}
