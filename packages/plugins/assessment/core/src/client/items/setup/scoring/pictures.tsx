import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// What a way of scoring looks like, in a few strokes: one amount, a table of
// them, a rule with what it takes. In ink where it is the one that is chosen.

const styles = stylex.create({
  seat: {
    display: 'flex',
    height: 52,
    alignItems: 'center',
    color: tokens.mutedForeground,
    transitionProperty: 'color',
    transitionDuration: '180ms',
  },
  on: { color: tokens.foreground },
  amount: { alignItems: 'baseline', gap: 4, paddingBlockStart: 3 },
  figure: {
    maxWidth: 150,
    overflow: 'hidden',
    fontSize: 38,
    lineHeight: '46px',
    fontWeight: 600,
    letterSpacing: '-0.03em',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  unit: { fontSize: 14 },
  cells: { display: 'grid', width: 98, gridTemplateColumns: 'repeat(3, 30px)', gap: 4 },
  cell: {
    display: 'grid',
    height: 24,
    placeItems: 'center',
    borderRadius: 6,
    fontSize: 12.5,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: tokens.surfaceMuted,
  },
  cellOn: { color: tokens.background, backgroundColor: tokens.foreground },
  rule: { gap: 7 },
  sign: {
    marginInline: '7px 5px',
    fontFamily: 'ui-serif, "New York", Georgia, serif',
    fontSize: 38,
    lineHeight: '46px',
    fontStyle: 'italic',
    fontWeight: 500,
  },
  taken: { width: 24, height: 24, borderRadius: 7, backgroundColor: tokens.surfaceMuted },
  first: { backgroundColor: tokens.foreground },
  second: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 38%, transparent)` },
})

const CELLS = [5, 4, 3, 3, 2, 1] as const
/** the one of them that is meant where it is chosen */
const MEANT = 3

export function MethodPicture({
  of,
  chosen,
  amount,
  unit,
}: {
  of: 'amount' | 'cells' | 'rule' | undefined
  chosen: boolean
  /** what one amount is, where there is one */
  amount: string
  unit: string
}): ReactNode {
  const seat = (extra: stylex.StyleXStyles, children: ReactNode) => (
    <span {...stylex.props(styles.seat, chosen && styles.on, extra)}>{children}</span>
  )
  if (of === 'amount') {
    return seat(
      styles.amount,
      <>
        <span {...stylex.props(styles.figure)}>{amount}</span>
        <span {...stylex.props(styles.unit)}>{unit}</span>
      </>,
    )
  }
  if (of === 'cells') {
    return seat(
      styles.cells,
      CELLS.map((figure, at) => (
        <span key={at} {...stylex.props(styles.cell, chosen && at === MEANT && styles.cellOn)}>
          {figure}
        </span>
      )),
    )
  }
  return seat(
    styles.rule,
    <>
      <span {...stylex.props(styles.sign)}>ƒ</span>
      <span {...stylex.props(styles.taken, chosen && styles.first)} />
      <span {...stylex.props(styles.taken, chosen && styles.second)} />
      <span {...stylex.props(styles.taken)} />
    </>,
  )
}
