import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useSlidingMark } from '@qualy/ui/use-sliding-mark'
import type { SideFace } from './side.ts'
import { bench, columns } from './widths.stylex.ts'
import * as m from '#messages'

// What the claim is read against: the rule and its limits, how it came to be
// here, and what else the same person handed in. One of them at a time, each
// as tall as the bench.

const styles = stylex.create({
  column: {
    position: { default: 'relative', [bench.narrow]: 'absolute' },
    insetBlock: { default: null, [bench.narrow]: 0 },
    insetInlineEnd: { default: null, [bench.narrow]: 0 },
    zIndex: { default: null, [bench.narrow]: 6 },
    boxSizing: 'border-box',
    display: { default: 'flex', [bench.narrow]: 'none' },
    width: { default: columns.side, [bench.narrow]: 'var(--q-side-column-width, 372px)' },
    minWidth: 280,
    maxWidth: '100%',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    boxShadow: { default: 'none', [bench.narrow]: tokens.elevation3 },
    backgroundColor: tokens.background,
  },
  out: { display: 'flex' },
  tabs: {
    position: 'relative',
    isolation: 'isolate',
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    gap: 22,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  tab: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    padding: 0,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: {
      default: `inset 0 -2px 0 ${tokens.foreground}`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  many: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  dot: {
    width: 6,
    height: 6,
    marginInlineStart: -1,
    borderRadius: 3,
    backgroundColor: tokens.warning,
  },
  sheet: {
    '--bench-side-ground': tokens.background,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    paddingInline: 24,
    overflowY: 'auto',
    // the search over the other claims stays where it is
    overscrollBehavior: 'none',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
})

export interface SideTab {
  readonly face: SideFace
  readonly name: string
  readonly many?: string
  /** something in it has to be seen: what it is */
  readonly dot?: string | undefined
}

export function SideColumn({
  tabs,
  face,
  out,
  onFace,
  children,
}: {
  tabs: readonly SideTab[]
  face: SideFace
  /** brought out over the papers, where there is no room for it beside them */
  out: boolean
  onFace: (face: SideFace) => void
  children: ReactNode
}) {
  const list = useRef<HTMLDivElement | null>(null)
  useSlidingMark(list)
  const step = (event: React.KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    const at = tabs.findIndex((tab) => tab.face === face)
    const next = tabs[(at + by + tabs.length) % tabs.length]!
    onFace(next.face)
    list.current?.querySelector<HTMLElement>(`[data-face="${next.face}"]`)?.focus()
  }
  return (
    <aside
      aria-label={m.bench_side()}
      data-testid="bench-side"
      data-bench-side=""
      data-out={out || undefined}
      {...stylex.props(styles.column, out && styles.out)}
    >
      <div ref={list} role="tablist" onKeyDown={step} {...stylex.props(styles.tabs)}>
        {tabs.map((tab) => (
          <button
            key={tab.face}
            type="button"
            role="tab"
            aria-selected={tab.face === face}
            tabIndex={tab.face === face ? 0 : -1}
            data-face={tab.face}
            onClick={() => onFace(tab.face)}
            {...stylex.props(styles.tab, tab.face === face && styles.on)}
          >
            {tab.name}
            {tab.many !== undefined && <span {...stylex.props(styles.many)}>{tab.many}</span>}
            {tab.dot !== undefined && (
              <span role="img" aria-label={tab.dot} {...stylex.props(styles.dot)} />
            )}
          </button>
        ))}
      </div>
      <div key={face} role="tabpanel" {...stylex.props(styles.sheet)}>
        {children}
      </div>
    </aside>
  )
}
