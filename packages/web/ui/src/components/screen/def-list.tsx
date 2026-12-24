import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Skeleton } from '../skeleton.tsx'
import { surfaceStyles } from './surface-styles.ts'

// Facts by name, one to a line.

const styles = stylex.create({
  // ---- definition rows -------------------------------------------------
  defLine: {
    display: 'grid',
    gridTemplateColumns: '6rem minmax(0, 1fr)',
    columnGap: 12,
    alignItems: 'baseline',
    paddingInline: 16,
    paddingBlock: 9,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  defList: { display: 'flex', flexDirection: 'column', margin: 0 },
  defLabel: { fontSize: 12, color: tokens.mutedForeground },
  defValue: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: 8,
    margin: 0,
    fontSize: 13,
  },
  // a fact list's line: the grid, the inset and the height a DefLine takes
  defBonesLine: {
    display: 'grid',
    gridTemplateColumns: '6rem minmax(0, 1fr)',
    columnGap: 12,
    alignItems: 'center',
    minHeight: 38,
    paddingInline: 16,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  defBonesLabel: { height: 11, width: '3rem', borderRadius: 3 },
  defBonesValue: { height: 13, borderRadius: 3 },
})

/** the list definition lines sit in */
export function DefList({ children }: { children: ReactNode }) {
  return <dl {...stylex.props(styles.defList)}>{children}</dl>
}

/** a label and what it says, one per line of a card */
export function DefLine({
  label,
  children,
  xstyle,
}: {
  label: string
  children: ReactNode
  xstyle?: stylex.StyleXStyles
}) {
  return (
    <div {...stylex.props(styles.defLine, xstyle)}>
      <dt {...stylex.props(styles.defLabel)}>{label}</dt>
      <dd {...stylex.props(styles.defValue)}>{children}</dd>
    </div>
  )
}

/**
 * A list of facts on its way, line for line: the label and the value where
 * a DefList will put them, so the card is the size it will be.
 */
export function DefListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div {...stylex.props(surfaceStyles.bones)} aria-hidden data-testid="def-bones">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} {...stylex.props(styles.defBonesLine)}>
          <Skeleton className={stylex.props(styles.defBonesLabel).className} />
          <Skeleton
            className={stylex.props(styles.defBonesValue).className}
            width={['34%', '22%', '46%', '18%', '40%'][index % 5]}
          />
        </div>
      ))}
    </div>
  )
}
