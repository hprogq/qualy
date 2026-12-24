import * as stylex from '@stylexjs/stylex'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { Edge } from './Edge.tsx'
import { ToneDot, type Tone } from './workbench-parts.tsx'
import { DEFAULT_WORKBENCH_SIZES, useWorkbenchSizes } from './workbench-sizes.ts'
import {
  SOURCE_MIN_WIDTH,
  TRY_MIN_WIDTH,
  PANEL_MIN_HEIGHT,
  paneStyles,
  workbenchStyles as w,
} from './workbench-styles.ts'
import * as m from '#messages'

// The formula workbench's frame, whatever it is showing.
//
// On a wide screen: a bar, the source, the try-run beside it, and under the
// source or both a panel of checks - the examples, what the compiler made of the
// code, the structure it takes. Whatever stands between the draft and a
// publication is one standing line at the very foot, and what is neither
// checked nor published - the versions, the tries this browser remembers -
// waits behind a drawer. On a phone the same parts are spread over one row
// of tabs, with that line and the two decisions standing under them.

/** the least room a dragged edge leaves the upper area, and the examples of a proposal */
const UPPER_MIN_HEIGHT = 200
const REVIEW_MIN_HEIGHT = 160
/** what stands under the panel then: the line at the foot */
const GATE_HEIGHT = 38

export interface WorkbenchTab {
  readonly value: string
  readonly label: string
  readonly tone?: Tone
  readonly count?: number
  readonly content: ReactNode
}

/** the one line between this state and a publication, at the foot of every width */
export interface WorkbenchGate {
  /** what the line is about, said once at its left edge */
  readonly label: string
  readonly tone: Tone
  readonly words: string
  /** the step that settles it, when there is one */
  readonly action?: ReactNode
  readonly testId?: string
  /** where it stands, for whoever reads the line without its words */
  readonly state?: string
}

// A state opened from the versions arrives from the right, the way it was
// picked, and the draft comes back from the left. Only a press inside the
// page moves anything: a link straight to a version simply is there.
const slideForward = stylex.keyframes({
  from: { transform: 'translateX(24px)', opacity: 0 },
  to: { transform: 'translateX(0)', opacity: 1 },
})
const slideBack = stylex.keyframes({
  from: { transform: 'translateX(-24px)', opacity: 0 },
  to: { transform: 'translateX(0)', opacity: 1 },
})

const REDUCED = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  // the slide happens inside a layer the frame clips, so the page never widens
  moving: { overflowX: 'clip' },
  movingLayer: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  movingForward: {
    animationName: { default: slideForward, [REDUCED]: 'none' },
    animationDuration: '200ms',
    animationTimingFunction: 'ease-out',
  },
  movingBack: {
    animationName: { default: slideBack, [REDUCED]: 'none' },
    animationDuration: '200ms',
    animationTimingFunction: 'ease-out',
  },
  desk: {
    position: 'relative',
    display: 'grid',
    flexGrow: 1,
    flexBasis: 500,
    minHeight: UPPER_MIN_HEIGHT + REVIEW_MIN_HEIGHT,
    minWidth: 0,
    overflow: 'hidden',
  },
  sideCell: { gridColumnStart: '3', gridRowStart: '1' },
  bottomCell: { gridColumnStart: '1', gridColumnEnd: '4', gridRowStart: '3' },
  afloat: {
    position: 'absolute',
    zIndex: 2,
    bottom: 28,
    left: 0,
    right: 0,
    display: 'flex',
    justifyContent: 'center',
    paddingInline: 12,
    pointerEvents: 'none',
  },
  tabList: { gap: 0 },
  tab: { height: 38, gap: 7, paddingInline: 12, borderRadius: 0, fontSize: 12.5 },
  tabPhone: { height: 40, gap: 6, paddingInline: 11, borderRadius: 0, fontSize: 13 },
  // the tab wraps what it is given in a label of its own, so the spacing
  // between the dot, the name and the count has to be inside
  tabWords: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  tabCount: {
    fontSize: 11,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  panelBody: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  phoneTabsFrame: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  phoneBody: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    overflowY: 'auto',
    backgroundColor: tokens.surface,
  },
  // the standing line: one fact and at most one step, whatever tab is open
  gate: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    height: GATE_HEIGHT,
    paddingInline: { default: 20, [breakpoints.phone]: layout.pageGutter },
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  gateLabel: {
    flexShrink: 0,
    marginRight: 2,
    fontWeight: 600,
    letterSpacing: '0.06em',
    color: tokens.surfaceMutedForeground,
  },
  gateWords: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // the two decisions, standing under every tab a phone shows
  foot: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 14,
    paddingInline: layout.pageGutter,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    backgroundColor: tokens.background,
  },
})

function TabWords({ tab }: { readonly tab: WorkbenchTab }) {
  return (
    <span {...stylex.props(styles.tabWords)}>
      {tab.tone === undefined || tab.tone === 'quiet' ? null : <ToneDot tone={tab.tone} />}
      {tab.label}
      {tab.count === undefined ? null : <span {...stylex.props(styles.tabCount)}>{tab.count}</span>}
    </span>
  )
}

function GateLine({ gate }: { readonly gate: WorkbenchGate }) {
  return (
    <div
      data-testid={gate.testId}
      data-tone={gate.tone}
      data-state={gate.state}
      {...stylex.props(styles.gate)}
    >
      <span {...stylex.props(styles.gateLabel)}>{gate.label}</span>
      <ToneDot tone={gate.tone} />
      <span {...stylex.props(styles.gateWords)}>{gate.words}</span>
      <span {...stylex.props(w.spring)} />
      {gate.action}
    </div>
  )
}

export function WorkbenchLayout({
  narrow,
  testId,
  status,
  motion,
  bar,
  notices,
  source,
  tryRun,
  tryLabel,
  panelTabs,
  panelTab,
  onPanelTab,
  panelActions,
  panelLabel,
  phoneTabs,
  phoneTab,
  onPhoneTab,
  gate,
  foot,
  afloat,
  reviewing = false,
  children,
}: {
  readonly narrow: boolean
  readonly testId: string
  readonly status?: string
  /** this state was just reached from inside the page: it arrives from a side */
  readonly motion?: 'forward' | 'back'
  readonly bar: ReactNode
  readonly notices?: ReactNode
  readonly source: ReactNode
  /** the try-run column, its head included */
  readonly tryRun: ReactNode
  readonly tryLabel: string
  readonly panelTabs: readonly WorkbenchTab[]
  readonly panelTab: string
  readonly onPanelTab: (value: string) => void
  readonly panelActions?: ReactNode
  readonly panelLabel: string
  readonly phoneTabs: readonly WorkbenchTab[]
  readonly phoneTab: string
  readonly onPhoneTab: (value: string) => void
  /** the standing line at the foot of either width */
  readonly gate?: WorkbenchGate
  /** a phone's standing decisions, under the line */
  readonly foot?: ReactNode
  /** what floats over the foot of a desk's workbench: what to do with everything it shows */
  readonly afloat?: ReactNode
  /** a proposal is up in the draft's place: the panel is given room for its examples */
  readonly reviewing?: boolean
  /** drawers and dialogs that belong to the view */
  readonly children?: ReactNode
}) {
  const { sizes, resize } = useWorkbenchSizes()
  const desk = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState<{ width: number; height: number }>()
  useLayoutEffect(() => {
    const node = desk.current
    if (narrow || !node) return
    const measure = () => setSpace({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [narrow])
  if (narrow) {
    return (
      <div
        data-testid={testId}
        data-status={status}
        {...stylex.props(paneStyles.workbench, motion !== undefined && styles.moving)}
      >
        <div
          {...stylex.props(
            styles.movingLayer,
            motion === 'forward' && styles.movingForward,
            motion === 'back' && styles.movingBack,
          )}
        >
          {bar}
          {notices}
          <Tabs value={phoneTab} onValueChange={onPhoneTab} xstyle={styles.phoneTabsFrame}>
            <div {...stylex.props(paneStyles.phoneTabs)}>
              <TabsList aria-label={panelLabel} xstyle={styles.tabList}>
                {phoneTabs.map((tab) => (
                  <TabsTrigger key={tab.value} value={tab.value} xstyle={styles.tabPhone}>
                    <TabWords tab={tab} />
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            {phoneTabs.map((tab) => (
              <TabsContent key={tab.value} value={tab.value} xstyle={styles.phoneBody}>
                {tab.content}
              </TabsContent>
            ))}
          </Tabs>
          {gate === undefined ? null : <GateLine gate={gate} />}
          {foot === undefined ? null : <div {...stylex.props(styles.foot)}>{foot}</div>}
        </div>
        {children}
      </div>
    )
  }
  // Constrain the visible sizes, leaving the user's preference intact so it
  // is restored when a cramped window grows or the column is dragged back.
  const tryMax = Math.max(TRY_MIN_WIDTH, (space?.width ?? Infinity) - SOURCE_MIN_WIDTH)
  const tryWidth = Math.max(TRY_MIN_WIDTH, Math.min(sizes.tryWidth, tryMax))
  const panelMin = reviewing ? REVIEW_MIN_HEIGHT : PANEL_MIN_HEIGHT
  const panelMax = Math.max(panelMin, (space?.height ?? Infinity) - UPPER_MIN_HEIGHT)
  const panelHeight = Math.max(panelMin, Math.min(sizes.panelHeight, panelMax))

  return (
    <div
      data-testid={testId}
      data-status={status}
      {...stylex.props(paneStyles.workbench, motion !== undefined && styles.moving)}
    >
      <div
        {...stylex.props(
          styles.movingLayer,
          motion === 'forward' && styles.movingForward,
          motion === 'back' && styles.movingBack,
        )}
      >
        {bar}
        {notices}
        <div
          ref={desk}
          {...stylex.props(styles.desk)}
          data-testid="workbench-panes"
          style={{
            gridTemplateColumns: `minmax(0, 1fr) 0 ${tryWidth}px`,
            gridTemplateRows: `minmax(${UPPER_MIN_HEIGHT}px, 1fr) 0 ${panelHeight}px`,
          }}
        >
          <div {...stylex.props(paneStyles.source)}>{source}</div>
          <Edge
            axis="x"
            label={m.workbench_resizeTry()}
            value={tryWidth}
            fallback={DEFAULT_WORKBENCH_SIZES.tryWidth}
            limits={() => ({ min: TRY_MIN_WIDTH, max: tryMax })}
            name="tryWidth"
            onResize={(value, settle) => resize('tryWidth', value, settle)}
          />
          <section aria-label={tryLabel} {...stylex.props(paneStyles.try, styles.sideCell)}>
            {tryRun}
          </section>
          <Edge
            axis="y"
            label={m.workbench_resizePanel()}
            value={panelHeight}
            fallback={DEFAULT_WORKBENCH_SIZES.panelHeight}
            limits={() => ({ min: panelMin, max: panelMax })}
            name="panelHeight"
            onResize={(value, settle) => resize('panelHeight', value, settle)}
          />
          <Tabs
            value={panelTab}
            onValueChange={onPanelTab}
            xstyle={[paneStyles.panel, styles.bottomCell]}
          >
            <div {...stylex.props(paneStyles.panelBar)}>
              <TabsList aria-label={panelLabel} xstyle={styles.tabList}>
                {panelTabs.map((tab) => (
                  <TabsTrigger key={tab.value} value={tab.value} xstyle={styles.tab}>
                    <TabWords tab={tab} />
                  </TabsTrigger>
                ))}
              </TabsList>
              <span {...stylex.props(w.spring)} />
              {panelActions}
            </div>
            {panelTabs.map((tab) => (
              <TabsContent key={tab.value} value={tab.value} xstyle={styles.panelBody}>
                {tab.content}
              </TabsContent>
            ))}
          </Tabs>
          {afloat === undefined ? null : <div {...stylex.props(styles.afloat)}>{afloat}</div>}
        </div>
        {gate === undefined ? null : <GateLine gate={gate} />}
      </div>
      {children}
    </div>
  )
}
