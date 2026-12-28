import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { ColumnHandle, PanelHandle } from '@qualy/ui/column-handle'
import { bench } from '@qualy/ui/theme/bench.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { WorkFrame } from '@qualy/ui/work-frame'
import * as m from '#messages'

// The sheet a formula is written on: a head, what is worked on, and at its
// foot a panel of a height of its own, which never follows what is in it - and
// at its other side a try, where there is room for one. How wide and how tall
// each stands is the reader's to say, and this browser remembers it.

const HEAD = 52

const styles = stylex.create({
  columns: { display: 'flex', minWidth: 0, minHeight: 0, flexGrow: 1 },
  work: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  // beside a try the work is a sheet of its own on the same ground
  beside: {
    borderStartEndRadius: { default: 14, [bench.noSide]: 0 },
    boxShadow: { default: `0 0 0 1px ${bench.edge}`, [bench.noSide]: 'none' },
  },
  body: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
  },
  foot: {
    boxSizing: 'border-box',
    display: 'flex',
    height: 'var(--q-workbench-foot-height, 348px)',
    // whatever was chosen in a taller window, the work keeps room of its own
    maxHeight: `calc(100% - ${String(HEAD + 150)}px)`,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  side: {
    boxSizing: 'border-box',
    display: { default: 'flex', [bench.noSide]: 'none' },
    width: 'var(--q-workbench-side-width, 344px)',
    maxWidth: '48%',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
  },
  sideEdge: { display: { default: 'block', [bench.noSide]: 'none' } },
})

/** the rail, and the sheet beside it with whatever is open */
export function Frame({
  testId,
  ...frame
}: {
  readonly rail: ReactNode
  readonly children: ReactNode
  readonly testId: string
  readonly status?: string
  /** the outline of one still on its way */
  readonly pending?: boolean
}) {
  return (
    <WorkFrame
      testId={testId}
      labels={{ rail: m.workbench_rail(), resize: m.workbench_resizeRail() }}
      {...frame}
    />
  )
}

/** what is worked on, with a panel under it and a try at its side */
export function Work({
  head,
  notices,
  children,
  foot,
  footLabel,
  side,
  sideLabel,
  decide,
}: {
  readonly head: ReactNode
  readonly notices?: ReactNode
  readonly children: ReactNode
  readonly foot?: ReactNode
  readonly footLabel?: string
  readonly side?: ReactNode
  readonly sideLabel?: string
  /** what may be done with everything above it, across the whole sheet */
  readonly decide?: ReactNode
}) {
  return (
    <>
      <div {...stylex.props(styles.columns)}>
        <div {...stylex.props(styles.work, side !== undefined && styles.beside)}>
          {head}
          {notices}
          <div {...stylex.props(styles.body)}>{children}</div>
          {foot !== undefined && (
            <>
              <PanelHandle
                preference="workbench-foot-height"
                panel="after"
                label={m.workbench_resizePanel()}
              />
              <section
                aria-label={footLabel}
                data-testid="formula-foot"
                {...stylex.props(styles.foot)}
              >
                {foot}
              </section>
            </>
          )}
        </div>
        {side !== undefined && (
          <>
            <ColumnHandle
              preference="workbench-side-width"
              column="after"
              label={m.workbench_resizeTry()}
              xstyle={styles.sideEdge}
            />
            <section
              aria-label={sideLabel}
              data-testid="formula-side"
              {...stylex.props(styles.side)}
            >
              {side}
            </section>
          </>
        )}
      </div>
      {decide}
    </>
  )
}
