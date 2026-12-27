import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { ColumnHandle, PanelHandle } from '@qualy/ui/column-handle'
import { Hints } from '@qualy/ui/hints'
import { Rail } from '@qualy/ui/rail'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { bench } from './frame.stylex.ts'
import * as m from '#messages'

// The editor of a formula from a tablet up: the formula's own rail on the
// page's ground, and beside it the sheet it is written on.
//
// The sheet holds the work - a head, what is worked on, and at its foot a panel
// of a height of its own, which never follows what is in it - and at its other
// side a try, where there is room for one. How wide and how tall each stands is
// the reader's to say, and this browser remembers it: all of it is CSS over
// kept values, so the first frame has it already.

/** the sheet's edge as it looks on the page, and opaque: the rail's chosen entry takes it away */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`
const REDUCE = '@media (prefers-reduced-motion: reduce)'
const HEAD = 52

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
    borderColor: EDGE,
    borderRadius: '16px 16px 0 0',
    overflow: 'hidden',
    backgroundColor: tokens.surfaceInset,
  },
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
    boxShadow: { default: `0 0 0 1px ${EDGE}`, [bench.noSide]: 'none' },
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
  rail,
  children,
  testId,
  status,
  pending = false,
}: {
  readonly rail: ReactNode
  readonly children: ReactNode
  readonly testId: string
  readonly status?: string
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
        <Rail label={m.workbench_rail()} testId="formula-rail" xstyle={styles.rail}>
          {rail}
        </Rail>
        <ColumnHandle
          preference="workbench-rail-width"
          column="before"
          quiet
          label={m.workbench_resizeRail()}
          xstyle={styles.railEdge}
        />
        <div {...stylex.props(styles.paper)}>{children}</div>
      </div>
    </Hints>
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
