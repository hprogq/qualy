import * as stylex from '@stylexjs/stylex'

import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Skeleton } from '../skeleton.tsx'
import { surfaceStyles } from './surface-styles.ts'

// Rows on their way, for a card that lists them.

const styles = stylex.create({
  bonesRow: {
    display: 'flex',
    minHeight: { default: 44, [breakpoints.phone]: 48 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingInline: 16,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  bonesLead: { height: 13, borderRadius: 3 },
  bonesFact: { height: 11, width: '3.5rem', borderRadius: 3, flexShrink: 0 },
})

/**
 * The shape of a table while its rows are still being fetched.
 *
 * Rows, not a rectangle the size of them. A reader waiting on a list is
 * waiting for names with facts beside them, and a slab says nothing about
 * what is coming - it also lands at whatever height it was written with and
 * then shoves the page when the real rows arrive. These are the rows.
 */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div {...stylex.props(surfaceStyles.bones)} aria-hidden data-testid="table-bones">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} {...stylex.props(styles.bonesRow)}>
          <Skeleton
            className={stylex.props(styles.bonesLead).className}
            width={['38%', '52%', '44%', '60%', '41%', '49%'][index % 6]}
          />
          <Skeleton className={stylex.props(styles.bonesFact).className} />
        </div>
      ))}
    </div>
  )
}
