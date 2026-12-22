import * as stylex from '@stylexjs/stylex'
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { PageLink, UiSlot } from '@qualy/web-runtime'
import { headerActions } from '@qualy/ui-contract'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { ArrowLeftIcon } from 'lucide-react'
import { workbenchStyles as w } from './workbench-styles.ts'

import {
  DEFAULT_WORKBENCH_SIZES,
  useWorkbenchSizes,
  type WorkbenchPlacement,
  type WorkbenchSizes,
} from './workbench-sizes.ts'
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

/** the least room a dragged edge leaves the source, the column and the upper area */
const SOURCE_MIN_WIDTH = 320
const TRY_MIN_WIDTH = 280
const UPPER_MIN_HEIGHT = 200
const PANEL_MIN_HEIGHT = 120
const REVIEW_MIN_HEIGHT = 160
/** Leave enough room for input changes and choices in a six-column table. */
const TABLE_WIDTH = 1000
const COMPACT_TABLE_WIDTH = 800
const SIDE_MIN_WIDTH = 316
/** what stands under the panel then: the line at the foot */
const GATE_HEIGHT = 38
/** how far one arrow key moves an edge */
const KEY_STEP = 16

/**
 * How a view stands, for the dot on its tab.
 *
 * 'working' is its own face on purpose: while the compiler is being asked
 * again, the answer is not yet known, and a dot that vanishes and comes back
 * reads as a fault of the page rather than as work in progress.
 */
export type Tone = 'good' | 'bad' | 'warn' | 'working' | 'quiet'

export interface WorkbenchTab {
  readonly value: string
  readonly label: string
  readonly tone?: Tone
  readonly count?: number
  readonly content: ReactNode
}

/** what the column beside the source holds besides the try-run, each a tab of its head */
export interface WorkbenchSide {
  readonly placement: WorkbenchPlacement
  readonly tabs: readonly WorkbenchTab[]
  /** the tab showing: `try` or one of the tabs' values */
  readonly value: string
  readonly onChange: (value: string) => void
  /** what the try-run says at the right of the head while it is the tab showing */
  readonly tryNote?: ReactNode
  /** told the element at the right of the head where the tab showing puts its own controls */
  readonly onHead?: (node: HTMLElement | null) => void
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

/** whether the workbench stands in place of the shell's bar, which it put away */
export const InPlaceOfShellBar = createContext(false)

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
  workbench: {
    display: 'flex',
    flexGrow: 1,
    minHeight: 0,
    flexDirection: 'column',
    backgroundColor: tokens.background,
  },
  bar: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingInline: 20,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  // the first row of the window, in line with a panel's head beside it; under
  // the shell's bar it is the second, and keeps to the height it needs
  barFirst: { minHeight: { default: layout.topBarHeight, [breakpoints.phone]: 44 } },
  compactBar: { paddingInline: layout.pageGutter, gap: 6 },
  // a frozen state is not the draft, and the bar is where that is noticed:
  // a tint across the whole bar, with the same rule under it as any other
  barFrozen: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 7%, ${tokens.background})`,
  },
  barPhone: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    paddingTop: 6,
    paddingBottom: 12,
    paddingInline: layout.pageGutter,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  barRow: { display: 'flex', minHeight: 32, alignItems: 'center', gap: 8 },
  back: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingInline: 8,
    marginLeft: -8,
    borderRadius: tokens.radiusMd,
    fontSize: 13,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: null, ':hover': tokens.surfaceMuted },
    textDecoration: 'none',
  },
  // Balance the back link's eight pixels of end padding.
  rule: {
    width: 1,
    marginRight: 8,
    alignSelf: 'stretch',
    flexShrink: 0,
    backgroundColor: tokens.border,
  },
  headingFrozen: { paddingBlock: 4 },
  heading: { display: 'flex', minWidth: 0, flexShrink: 1, flexDirection: 'column', gap: 2 },
  headingPhone: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 4 },
  titleLine: { display: 'flex', minWidth: 0, height: 30, alignItems: 'center', gap: 8 },
  statusLine: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  actions: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8 },
  // a phone keeps the shell's bar, and what is in it
  shellTools: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    alignItems: 'stretch',
  },
  // One capsule in two halves: the assistant's key, and beside it what this
  // page has to ask of it. Told by the key being drawn, so the capsule is
  // whole in the server's html and is not there for a reader without one.
  split: {
    borderRadius: 999,
    boxShadow: { default: null, ':has([data-assistant-key])': `0 0 0 1px ${tokens.border}` },
  },
  splitMenu: {
    display: {
      default: 'none',
      [stylex.when.ancestor(':has([data-assistant-key])')]: 'flex',
    },
    borderLeftWidth: 1,
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
  },

  upper: { display: 'flex', flexGrow: 1, minHeight: 0 },
  // Only the spans change: the panels and their editors stay mounted
  // while resizing or switching placement.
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
  tall: { gridRowEnd: '4' },
  inset: {
    gridColumnEnd: '2',
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: tokens.border,
  },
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
  sourcePane: {
    position: 'relative',
    display: 'flex',
    minWidth: SOURCE_MIN_WIDTH,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: tokens.border,
  },
  tryPane: {
    display: 'flex',
    minWidth: TRY_MIN_WIDTH,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
  },

  panel: {
    display: 'flex',
    containerType: 'inline-size',
    minWidth: 0,
    minHeight: PANEL_MIN_HEIGHT,
    flexShrink: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
  },
  panelBar: {
    display: 'flex',
    flexWrap: 'wrap',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.background,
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
  side: { display: 'flex', minHeight: 0, height: '100%', flexDirection: 'column' },
  // The column's head when it holds more than the try-run: the same bar a
  // lone column hangs from, with the names in it as tabs - so the column
  // still has one head, on the same rule as the source pane's beside it.
  sideHead: {
    display: 'flex',
    height: 38,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingLeft: 6,
    paddingRight: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  sideTab: {
    height: 38,
    gap: 6,
    paddingInline: 10,
    borderRadius: 0,
    fontSize: 13,
    fontWeight: 600,
  },
  // what the tab showing says or offers, at the head's right edge
  sideNote: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 4 },
  away: { display: 'none' },

  // The workbench before it arrives, drawn from the same styles the real one
  // uses: the same bar, the same split, the same panel at the same heights.
  // What lands then lands in an outline already on screen, instead of
  // replacing four grey lines in a corner with a three-pane tool.
  waitBar: { display: 'flex', alignItems: 'center', gap: 12, paddingInline: 12 },
  waitSpring: { flexGrow: 1 },
  waitCode: { display: 'flex', flexDirection: 'column', gap: 9, padding: 16 },
  waitTry: { display: 'flex', flexDirection: 'column', gap: 14, padding: 16 },
  waitField: { display: 'flex', flexDirection: 'column', gap: 6 },
  waitPanel: { display: 'flex', flexDirection: 'column', gap: 10, padding: 16 },
  waitRow: { display: 'flex', alignItems: 'center', gap: 12 },
  waitTabs: { display: 'flex', alignItems: 'center', gap: 16, paddingInline: 12 },

  phoneTabs: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    overflowX: 'auto',
    scrollbarWidth: 'none',
  },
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

  dot: {
    display: 'inline-block',
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)`,
  },
  dotGood: { backgroundColor: tokens.success },
  dotBad: { backgroundColor: tokens.danger },
  dotWarn: { backgroundColor: tokens.warning },
  // the answer is on its way: a ring where a filled dot will be
  dotWorking: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.mutedForeground} 55%, transparent)`,
  },

  // a column's name, as a bar the column hangs from: as tall as the source
  // pane's head beside it, on the same rule, so the two read as one row
  columnHead: {
    display: 'flex',
    height: 38,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  columnTitle: {
    flexShrink: 0,
    margin: 0,
    fontSize: 13,
    fontWeight: 600,
    color: tokens.foreground,
  },

  edgeX: { position: 'relative', gridColumnStart: '2', gridRowStart: '1', width: 0, zIndex: 3 },
  edgeY: {
    position: 'relative',
    gridColumnStart: '1',
    gridColumnEnd: '4',
    gridRowStart: '2',
    height: 0,
    zIndex: 3,
  },
  insetEdge: { gridColumnEnd: '2' },
  // The hit area straddles the rule it moves; the rule lights up under the
  // pointer, under the keyboard and while it is being dragged.
  handle: {
    position: 'absolute',
    borderWidth: 0,
    padding: 0,
    outlineStyle: 'none',
    backgroundColor: 'transparent',
    touchAction: 'none',
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
  },
  handleX: {
    top: 0,
    bottom: 0,
    left: -4,
    width: 9,
    cursor: 'col-resize',
    backgroundImage: {
      default: 'none',
      ':hover': `linear-gradient(to right, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      ':focus-visible': `linear-gradient(to right, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      '[data-dragging]': `linear-gradient(to right, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
    },
  },
  handleY: {
    left: 0,
    right: 0,
    top: -4,
    height: 9,
    cursor: 'row-resize',
    backgroundImage: {
      default: 'none',
      ':hover': `linear-gradient(to bottom, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      ':focus-visible': `linear-gradient(to bottom, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      '[data-dragging]': `linear-gradient(to bottom, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
    },
  },
})

/** the dot a tab or a line carries */
export function ToneDot({ tone }: { readonly tone: Tone }) {
  return (
    <span
      aria-hidden
      data-tone={tone}
      {...stylex.props(
        styles.dot,
        tone === 'good' && styles.dotGood,
        tone === 'bad' && styles.dotBad,
        tone === 'warn' && styles.dotWarn,
        tone === 'working' && styles.dotWorking,
      )}
    />
  )
}

/** a column's name, as the bar the column hangs from */
export function ColumnHead({
  title,
  note,
  action,
}: {
  readonly title: string
  readonly note?: ReactNode
  readonly action?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.columnHead)}>
      <h2 {...stylex.props(styles.columnTitle)}>{title}</h2>
      <span {...stylex.props(w.spring)} />
      {note}
      {action}
    </div>
  )
}

/**
 * What the shell's bar offers on every page, the assistant's key among it,
 * kept in the bar standing in its place. `menu` is joined to that key.
 */
function ShellTools({ menu }: { menu?: ReactNode }) {
  if (!useContext(InPlaceOfShellBar)) return null
  const joined = menu !== undefined && menu !== null
  return (
    <div
      data-testid="workbench-shell-tools"
      data-split={joined ? '' : undefined}
      {...stylex.props(styles.shellTools, joined && styles.split, stylex.defaultMarker())}
    >
      <UiSlot token={headerActions} waitForFirstPaint />
      {joined ? <div {...stylex.props(styles.splitMenu)}>{menu}</div> : null}
    </div>
  )
}

export function WorkbenchBar({
  narrow,
  frozen = false,
  backLabel,
  onBack,
  title,
  badge,
  status,
  actions,
  phoneActions,
  phoneMenu,
  shellMenu,
  titleRef,
}: {
  readonly narrow: boolean
  /** this bar stands over a state that cannot be edited */
  readonly frozen?: boolean
  readonly backLabel: string
  /** where the way back goes, when it is not the list of formulas */
  readonly onBack?: () => void
  readonly title: ReactNode
  readonly badge?: ReactNode
  readonly status?: ReactNode
  /** what a wide bar holds at its right edge */
  readonly actions?: ReactNode
  /** what a phone's bar holds beside the way back */
  readonly phoneActions?: ReactNode
  readonly phoneMenu?: ReactNode
  /** joined to the assistant's key, while that key stands in this bar */
  readonly shellMenu?: ReactNode
  readonly titleRef?: (node: HTMLElement | null) => void
}) {
  const compact = narrow && !frozen
  const first = useContext(InPlaceOfShellBar)
  const back =
    onBack === undefined ? (
      <PageLink
        page="assessment-formula/list"
        aria-label={backLabel}
        className={stylex.props(styles.back).className}
      >
        <ArrowLeftIcon size={15} aria-hidden />
        {compact ? null : <span>{backLabel}</span>}
      </PageLink>
    ) : (
      <button
        type="button"
        data-testid="formula-back-to-draft"
        onClick={onBack}
        {...stylex.props(styles.back)}
      >
        <ArrowLeftIcon size={15} aria-hidden />
        <span>{backLabel}</span>
      </button>
    )
  if (narrow && frozen) {
    return (
      <header {...stylex.props(styles.barPhone, styles.barFrozen)}>
        <div {...stylex.props(styles.barRow)}>
          {back}
          <span {...stylex.props(w.spring)} />
          {phoneActions}
          {phoneMenu}
        </div>
        <div ref={titleRef} {...stylex.props(styles.headingPhone)}>
          <div {...stylex.props(styles.titleLine)}>
            {title}
            {badge}
          </div>
          <div {...stylex.props(styles.statusLine)}>{status}</div>
        </div>
      </header>
    )
  }
  return (
    <header
      {...stylex.props(
        styles.bar,
        first && styles.barFirst,
        compact && styles.compactBar,
        frozen && styles.barFrozen,
      )}
    >
      {back}
      {compact ? null : <span aria-hidden {...stylex.props(styles.rule)} />}
      <div ref={titleRef} {...stylex.props(styles.heading, frozen && styles.headingFrozen)}>
        <div {...stylex.props(styles.titleLine)}>
          {title}
          {badge}
        </div>
        {status === undefined ? null : <div {...stylex.props(styles.statusLine)}>{status}</div>}
      </div>
      <span {...stylex.props(w.spring)} />
      <div {...stylex.props(styles.actions)}>
        <ShellTools menu={shellMenu} />
        {compact ? (
          <>
            {phoneActions}
            {phoneMenu}
          </>
        ) : (
          actions
        )}
      </div>
    </header>
  )
}

/**
 * A draggable edge between two regions. It sizes the region AFTER it - the
 * column to its right, the panel below - so moving it toward that region
 * makes the region smaller. Arrow keys move it a step at a time, and a
 * double press puts the region back to its default size.
 */
function Edge({
  tall,
  name,
  axis,
  label,
  value,
  fallback,
  limits,
  onResize,
}: {
  readonly tall: boolean
  /** which size the edge moves, for a test to find it by */
  readonly name: keyof WorkbenchSizes
  readonly axis: 'x' | 'y'
  readonly label: string
  readonly value: number
  readonly fallback: number
  /** measured when a drag starts, since the room around it may have changed */
  readonly limits: () => { readonly min: number; readonly max: number }
  readonly onResize: (value: number, settle: boolean, reset?: boolean) => void
}) {
  const [dragging, setDragging] = useState(false)
  const origin = useRef<{ pointer: number; value: number; min: number; max: number } | null>(null)
  const clamp = (next: number, min: number, max: number) => Math.min(Math.max(next, min), max)
  const at = (event: { clientX: number; clientY: number }) =>
    axis === 'x' ? event.clientX : event.clientY

  const settleKey = (delta: number) => {
    const { min, max } = limits()
    onResize(clamp(value + delta, min, Math.max(min, max)), true)
  }

  return (
    <div
      {...stylex.props(
        axis === 'x' ? styles.edgeX : styles.edgeY,
        tall && (axis === 'x' ? styles.tall : styles.insetEdge),
      )}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
        aria-valuenow={value}
        data-testid="workbench-edge"
        data-size={name}
        data-dragging={dragging ? true : undefined}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          const { min, max } = limits()
          origin.current = { pointer: at(event), value, min, max: Math.max(min, max) }
          try {
            event.currentTarget.setPointerCapture(event.pointerId)
          } catch {
            // a pointer the browser no longer tracks still drags while it moves over the edge
          }
          setDragging(true)
          document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize'
          document.body.style.userSelect = 'none'
        }}
        onPointerMove={(event) => {
          const start = origin.current
          if (start === null) return
          onResize(clamp(start.value - (at(event) - start.pointer), start.min, start.max), false)
        }}
        onPointerUp={(event) => {
          const start = origin.current
          if (start === null) return
          origin.current = null
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
          setDragging(false)
          document.body.style.cursor = ''
          document.body.style.userSelect = ''
          onResize(clamp(start.value - (at(event) - start.pointer), start.min, start.max), true)
        }}
        onDoubleClick={() => onResize(fallback, true, true)}
        onKeyDown={(event) => {
          const grow = axis === 'x' ? 'ArrowLeft' : 'ArrowUp'
          const shrink = axis === 'x' ? 'ArrowRight' : 'ArrowDown'
          if (event.key === grow) settleKey(KEY_STEP)
          else if (event.key === shrink) settleKey(-KEY_STEP)
          else return
          event.preventDefault()
        }}
        {...stylex.props(styles.handle, axis === 'x' ? styles.handleX : styles.handleY)}
      />
    </div>
  )
}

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
  side,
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
  /** the try-run column; its head included, unless the column holds more than it */
  readonly tryRun: ReactNode
  readonly tryLabel: string
  /** what else the column beside the source holds, when it holds more than the try-run */
  readonly side?: WorkbenchSide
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
        {...stylex.props(styles.workbench, motion !== undefined && styles.moving)}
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
            <div {...stylex.props(styles.phoneTabs)}>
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
  const tryMin = side === undefined ? TRY_MIN_WIDTH : SIDE_MIN_WIDTH
  const tryMax = Math.max(tryMin, (space?.width ?? Infinity) - SOURCE_MIN_WIDTH)
  const tryWidth = Math.max(tryMin, Math.min(sizes.tryWidth, tryMax))
  const panelMin = reviewing ? REVIEW_MIN_HEIGHT : PANEL_MIN_HEIGHT
  const panelMax = Math.max(panelMin, (space?.height ?? Infinity) - UPPER_MIN_HEIGHT)
  const left = (space?.width ?? 0) - tryWidth
  const tall =
    side !== undefined &&
    side.placement !== 'bottom' &&
    left >= (side.placement === 'side' ? COMPACT_TABLE_WIDTH : TABLE_WIDTH)
  // Keep the comparison and examples in place when trying a proposal.
  // A drag always overrides the default until the reader resets the edge.
  const autoHeight =
    side !== undefined && (reviewing || side.value !== 'try') && !tall && !sizes.panelPinned
  const preferredHeight =
    autoHeight && space
      ? Math.min(sizes.panelHeight, Math.round(space.height * 0.35))
      : sizes.panelHeight
  const panelHeight = Math.max(panelMin, Math.min(preferredHeight, panelMax))

  return (
    <div
      data-testid={testId}
      data-status={status}
      {...stylex.props(styles.workbench, motion !== undefined && styles.moving)}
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
          data-layout={tall ? 'side' : 'bottom'}
          style={{
            gridTemplateColumns: `minmax(0, 1fr) 0 ${tryWidth}px`,
            gridTemplateRows: `minmax(${UPPER_MIN_HEIGHT}px, 1fr) 0 ${panelHeight}px`,
          }}
        >
          <div {...stylex.props(styles.sourcePane)}>{source}</div>
          <Edge
            axis="x"
            label={m.workbench_resizeTry()}
            tall={tall}
            value={tryWidth}
            fallback={DEFAULT_WORKBENCH_SIZES.tryWidth}
            limits={() => ({ min: tryMin, max: tryMax })}
            name="tryWidth"
            onResize={(value, settle) => resize('tryWidth', value, settle)}
          />
          <section
            aria-label={tryLabel}
            {...stylex.props(styles.tryPane, styles.sideCell, tall && styles.tall)}
          >
            {side === undefined ? (
              tryRun
            ) : (
              <Tabs value={side.value} onValueChange={side.onChange} xstyle={styles.side}>
                <div {...stylex.props(styles.sideHead)} data-testid="formula-side-head">
                  <TabsList aria-label={tryLabel} xstyle={styles.tabList}>
                    <TabsTrigger value="try" xstyle={styles.sideTab}>
                      {tryLabel}
                    </TabsTrigger>
                    {side.tabs.map((tab) => (
                      <TabsTrigger
                        key={tab.value}
                        data-testid={`formula-panel-${tab.value}`}
                        value={tab.value}
                        xstyle={styles.sideTab}
                      >
                        <TabWords tab={tab} />
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <span {...stylex.props(w.spring)} />
                  {side.value === 'try' ? (
                    <span {...stylex.props(styles.sideNote)}>{side.tryNote}</span>
                  ) : null}
                  {/* the panel showing puts its own controls here */}
                  <span
                    ref={side.onHead}
                    {...stylex.props(styles.sideNote, side.value === 'try' && styles.away)}
                  />
                </div>
                <TabsContent value="try" xstyle={styles.panelBody}>
                  {tryRun}
                </TabsContent>
                {side.tabs.map((tab) => (
                  <TabsContent key={tab.value} value={tab.value} xstyle={styles.panelBody}>
                    {tab.content}
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </section>
          <Edge
            axis="y"
            label={m.workbench_resizePanel()}
            tall={tall}
            value={panelHeight}
            fallback={DEFAULT_WORKBENCH_SIZES.panelHeight}
            limits={() => ({ min: panelMin, max: panelMax })}
            name="panelHeight"
            onResize={(value, settle, reset) => resize('panelHeight', value, settle, reset)}
          />
          <Tabs
            value={panelTab}
            onValueChange={onPanelTab}
            xstyle={[styles.panel, styles.bottomCell, tall && styles.inset]}
          >
            <div {...stylex.props(styles.panelBar)}>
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
          {afloat === undefined ? null : (
            <div {...stylex.props(styles.afloat)} style={tall ? { right: tryWidth } : undefined}>
              {/* Balance the sidebar to centre on the page. The spacer can shrink
                  so the actions never cover the message input. */}
              {tall ? <span aria-hidden style={{ width: tryWidth }} /> : null}
              {afloat}
            </div>
          )}
        </div>
        {gate === undefined ? null : <GateLine gate={gate} />}
      </div>
      {children}
    </div>
  )
}

/** an uneven run of code, because a stack of equal bars reads as a progress bar */
const CODE_WIDTHS = ['38%', '64%', '52%', '71%', '44%', '58%', '30%', '66%', '48%', '35%']

/**
 * The workbench, waiting.
 *
 * Its own layout rather than a placeholder in a corner: the bar, the source
 * pane beside the try column at the width the reader last left it, and the
 * panel under both. A formula editor is a three-pane tool, and four grey
 * lines said nothing about which three.
 */
export function WorkbenchSkeleton({ narrow }: { narrow: boolean }) {
  const { sizes } = useWorkbenchSizes()
  const first = useContext(InPlaceOfShellBar)
  const code = (
    <div {...stylex.props(styles.waitCode)}>
      {CODE_WIDTHS.map((width, index) => (
        <Skeleton key={index} height={11} width={width} radius={4} />
      ))}
    </div>
  )
  const tryColumn = (
    <div {...stylex.props(styles.waitTry)}>
      {[0, 1, 2].map((index) => (
        <span key={index} {...stylex.props(styles.waitField)}>
          <Skeleton height={10} width="34%" radius={4} />
          <Skeleton height={32} radius={6} />
        </span>
      ))}
      <span {...stylex.props(styles.waitRow)}>
        <Skeleton height={32} width="100%" radius={6} />
      </span>
    </div>
  )
  const panelRows = (
    <div {...stylex.props(styles.waitPanel)}>
      {['46%', '62%', '38%', '55%'].map((width, index) => (
        <span key={index} {...stylex.props(styles.waitRow)}>
          <Skeleton height={11} width={width} radius={4} />
          <span {...stylex.props(styles.waitSpring)} />
          <Skeleton height={11} width="4rem" radius={4} />
        </span>
      ))}
    </div>
  )
  const bar = (
    <div {...stylex.props(styles.bar, first && styles.barFirst)}>
      <span {...stylex.props(styles.waitBar)}>
        <Skeleton height={14} width={180} radius={4} />
        <Skeleton height={10} width={90} radius={4} />
      </span>
      <span {...stylex.props(styles.waitSpring)} />
      <ShellTools />
      <span {...stylex.props(styles.waitBar)}>
        <Skeleton height={28} width={76} radius={6} />
        <Skeleton height={28} width={76} radius={6} />
      </span>
    </div>
  )

  if (narrow) {
    return (
      <div {...stylex.props(styles.workbench)} data-testid="formula-workbench-waiting" aria-busy>
        {bar}
        <div {...stylex.props(styles.phoneTabs, styles.waitTabs)}>
          {[60, 48, 54].map((width, index) => (
            <Skeleton key={index} height={11} width={width} radius={4} />
          ))}
        </div>
        {code}
      </div>
    )
  }
  return (
    <div {...stylex.props(styles.workbench)} data-testid="formula-workbench-waiting" aria-busy>
      {bar}
      <div {...stylex.props(styles.upper)}>
        <div {...stylex.props(styles.sourcePane)}>{code}</div>
        <section {...stylex.props(styles.tryPane)} style={{ width: sizes.tryWidth }}>
          {tryColumn}
        </section>
      </div>
      <div {...stylex.props(styles.panel)} style={{ height: sizes.panelHeight }}>
        <div {...stylex.props(styles.panelBar, styles.waitTabs)}>
          {[56, 44, 62].map((width, index) => (
            <Skeleton key={index} height={11} width={width} radius={4} />
          ))}
        </div>
        {panelRows}
      </div>
    </div>
  )
}
