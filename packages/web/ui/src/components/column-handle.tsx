'use client'
import { useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useHydrating } from '../hooks/use-hydrating.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import {
  layoutPreferenceSpec,
  type LayoutShare,
  setLayoutPreference,
} from './layout-preferences.tsx'

// The boundary between a column and what lies beside it, which the reader
// moves: by hand, by the arrows, and back to where the page would put it by a
// double press.
//
// The column says itself how wide it is and how far it may go, in CSS, with
// the width kept in this browser as one of the values it is made of. So the
// first paint has it already, a smaller window takes from it what it has to,
// and nothing here measures the page to lay it out.

const styles = stylex.create({
  // it has no room of its own: the line it stands on is the column's
  seat: { position: 'relative', zIndex: 3, width: 0, flexShrink: 0, alignSelf: 'stretch' },
  handle: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: -6,
    display: 'flex',
    width: 12,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: 'col-resize',
    touchAction: 'none',
  },
  rule: {
    position: 'absolute',
    insetBlock: 0,
    width: 2,
    backgroundColor: tokens.foreground,
    opacity: { default: 0, [stylex.when.ancestor(':hover')]: 0.16 },
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  ruleHeld: { opacity: 0.45 },
  // always there, if faintly: a boundary that shows itself only under the
  // pointer is one nobody knows can move
  grip: {
    width: 4,
    height: 32,
    borderRadius: 2,
    backgroundColor: tokens.foreground,
    opacity: { default: 0.14, [stylex.when.ancestor(':hover')]: 0.5 },
    scale: { default: '1', [stylex.when.ancestor(':hover')]: '1 1.25' },
    transitionProperty: {
      default: 'opacity, scale',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
    transitionDuration: '150ms',
  },
  gripHeld: { opacity: 0.7, scale: '1 1.25' },
  ringed: {
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
})

const STEP = 16
const STRIDE = 64

export function ColumnHandle({
  preference,
  column,
  label,
  title,
  xstyle,
}: {
  preference: LayoutShare
  /** which of its neighbours it sizes */
  column: 'before' | 'after'
  /** spoken name of the boundary */
  label: string
  title?: string | undefined
  xstyle?: stylex.StyleXStyles
}) {
  const { min, max } = layoutPreferenceSpec[preference]
  const seat = useRef<HTMLDivElement | null>(null)
  const grab = useRef<{ x: number; width: number; moved: boolean } | null>(null)
  const [held, setHeld] = useState(false)
  const [wide, setWide] = useState<number | null>(null)
  const hydrating = useHydrating()
  const sized = () => {
    const beside =
      column === 'before' ? seat.current?.previousElementSibling : seat.current?.nextElementSibling
    return beside instanceof HTMLElement ? beside : null
  }
  const widthOf = (element: HTMLElement) => Math.round(element.getBoundingClientRect().width)
  // said to whoever moves it by ear; the layout has no use for it
  useLayoutEffect(() => {
    const element = sized()
    if (element === null) return
    const watch = new ResizeObserver(() => setWide(widthOf(element)))
    watch.observe(element)
    return () => watch.disconnect()
    // the neighbour is the same for as long as this stands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /** towards the reader's right it grows on one side of the boundary and shrinks on the other */
  const toward = column === 'before' ? 1 : -1
  const release = (keep: boolean) => {
    const from = grab.current
    if (from === null) return
    grab.current = null
    setHeld(false)
    const element = sized()
    if (element === null) return
    // what it came to, which may be less than was asked of it
    const reached = widthOf(element)
    if (keep && from.moved) setLayoutPreference(preference, reached)
    element.style.removeProperty('width')
  }
  /** goes there in a movement rather than a jump, where that is wanted */
  const settle = (next: number | null) => {
    const element = sized()
    if (element === null) return
    const before = widthOf(element)
    setLayoutPreference(preference, next)
    const after = widthOf(element)
    if (before === after || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    element.animate([{ width: `${String(before)}px` }, { width: `${String(after)}px` }], {
      duration: 180,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    })
  }
  return (
    <div ref={seat} {...stylex.props(styles.seat, xstyle)}>
      <button
        type="button"
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={wide ?? undefined}
        title={title}
        disabled={hydrating}
        data-column={preference}
        onPointerDown={(event) => {
          const element = sized()
          if (event.button !== 0 || element === null) return
          grab.current = { x: event.clientX, width: widthOf(element), moved: false }
          setHeld(true)
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const from = grab.current
          const element = sized()
          if (from === null || element === null) return
          const by = (event.clientX - from.x) * toward
          if (by !== 0) from.moved = true
          const next = Math.min(max, Math.max(min, from.width + by))
          element.style.width = `${String(next)}px`
        }}
        onPointerUp={() => release(true)}
        onPointerCancel={() => release(false)}
        onLostPointerCapture={() => release(false)}
        onDoubleClick={() => settle(null)}
        onKeyDown={(event) => {
          const element = sized()
          if (element === null) return
          const step = event.shiftKey ? STRIDE : STEP
          const next =
            event.key === 'ArrowLeft'
              ? widthOf(element) - step * toward
              : event.key === 'ArrowRight'
                ? widthOf(element) + step * toward
                : event.key === 'Home'
                  ? min
                  : event.key === 'End'
                    ? max
                    : event.key === 'Enter'
                      ? null
                      : undefined
          if (next === undefined) return
          event.preventDefault()
          settle(next)
        }}
        {...stylex.props(styles.handle, styles.ringed, stylex.defaultMarker())}
      >
        <span aria-hidden {...stylex.props(styles.rule, held && styles.ruleHeld)} />
        <span aria-hidden {...stylex.props(styles.grip, held && styles.gripHeld)} />
      </button>
    </div>
  )
}
