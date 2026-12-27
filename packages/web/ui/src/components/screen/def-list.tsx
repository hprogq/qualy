import * as stylex from '@stylexjs/stylex'

import { tokens } from '../../theme/tokens.stylex.ts'
import { Skeleton } from '../skeleton.tsx'
import { surfaceStyles } from './surface-styles.ts'

// Facts by name, one to a line.

const styles = stylex.create({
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
