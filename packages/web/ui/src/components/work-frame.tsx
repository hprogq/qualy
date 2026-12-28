import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ColumnHandle } from './column-handle.tsx'
import { Hints } from './hints.tsx'
import { Rail } from './rail/index.ts'
import { bench } from '../theme/bench.stylex.ts'
import { layoutPreferenceRoot } from '../theme/layout-preference.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// One thing in a page of its own, from a tablet up: its rail on the page's
// ground, with everything there is of it, and beside it the sheet it is worked
// on. How wide the rail stands is the reader's to say, and this browser
// remembers it for every page like this: all of it is CSS over kept values, so
// the first frame has it already.

const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  root: {
    containerType: 'inline-size',
    containerName: 'bench',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    fontSize: 14,
    lineHeight: '22px',
  },
  rail: {
    width: {
      default: 'var(--q-workbench-rail-width, 276px)',
      [stylex.when.ancestor('[data-ui-folded~="workbench-rail-folded"]', layoutPreferenceRoot)]: 88,
      [bench.slim]: 88,
    },
    transitionProperty: 'width',
    // the hand that drags it is not followed at a distance
    transitionDuration: { default: '220ms', ':is([style*="width"])': '0ms', [REDUCE]: '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
  },
  // folded, there is no width to choose
  railEdge: {
    display: {
      default: 'block',
      [stylex.when.ancestor('[data-ui-folded~="workbench-rail-folded"]', layoutPreferenceRoot)]:
        'none',
      [bench.slim]: 'none',
    },
  },
  paper: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    marginInlineEnd: 16,
    borderWidth: '1px 1px 0',
    borderStyle: 'solid',
    borderColor: bench.edge,
    borderRadius: '16px 16px 0 0',
    overflow: 'hidden',
    backgroundColor: tokens.surfaceInset,
  },
})

export function WorkFrame({
  rail,
  children,
  testId,
  status,
  labels,
  pending = false,
}: {
  readonly rail: ReactNode
  readonly children: ReactNode
  /** of the whole, and with `-rail` after it of its rail */
  readonly testId: string
  readonly status?: string | undefined
  readonly labels: { readonly rail: string; readonly resize: string }
  /** the outline of one still on its way */
  readonly pending?: boolean
}) {
  return (
    <Hints>
      <div
        data-testid={testId}
        data-status={status}
        // the shell's own rail makes way for this one
        data-screen-aside=""
        aria-busy={pending || undefined}
        {...stylex.props(styles.root)}
      >
        <Rail label={labels.rail} testId={`${testId}-rail`} xstyle={styles.rail}>
          {rail}
        </Rail>
        <ColumnHandle
          preference="workbench-rail-width"
          column="before"
          quiet
          label={labels.resize}
          xstyle={styles.railEdge}
        />
        <div {...stylex.props(styles.paper)}>{children}</div>
      </div>
    </Hints>
  )
}
