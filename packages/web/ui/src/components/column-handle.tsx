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

// The boundary between a column or a panel and what lies beside it, which the
// reader moves: by hand, by the arrows, and back to where the page would put it
// by a double press.
//
// What is sized says itself how large it is and how far it may go, in CSS, with
// the size kept in this browser as one of the values it is made of. So the
// first paint has it already, a smaller window takes from it what it has to,
// and nothing here measures the page to lay it out.

const styles = stylex.create({
  // it has no room of its own: the line it stands on is the column's
  seat: { position: 'relative', zIndex: 3, flexShrink: 0, alignSelf: 'stretch' },
  seatX: { width: 0 },
  seatY: { height: 0 },
  handle: {
    position: 'absolute',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outline: 'none',
    touchAction: 'none',
  },
  handleX: { insetBlock: 0, insetInlineStart: -6, width: 12, cursor: 'col-resize' },
  handleY: { insetInline: 0, insetBlockStart: -6, height: 12, cursor: 'row-resize' },
  rule: {
    position: 'absolute',
    backgroundColor: tokens.foreground,
    opacity: { default: 0, [stylex.when.ancestor(':hover')]: 0.16 },
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  ruleX: { insetBlock: 0, width: 2 },
  ruleY: { insetInline: 0, height: 2 },
  ruleHeld: { opacity: 0.45 },
  // always there, if faintly: a boundary that shows itself only under the
  // pointer is one nobody knows can move
  grip: {
    borderRadius: 2,
    backgroundColor: tokens.foreground,
    opacity: { default: 0.14, [stylex.when.ancestor(':hover')]: 0.5 },
    transitionProperty: {
      default: 'opacity, scale',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
    transitionDuration: '150ms',
  },
  gripX: {
    width: 4,
    height: 32,
    scale: { default: '1', [stylex.when.ancestor(':hover')]: '1 1.25' },
  },
  gripY: {
    width: 32,
    height: 4,
    scale: { default: '1', [stylex.when.ancestor(':hover')]: '1.25 1' },
  },
  // between two parts that are drawn as one it waits for the pointer
  gripQuiet: { opacity: { default: 0, [stylex.when.ancestor(':hover')]: 0.5 } },
  gripHeld: { opacity: 0.7 },
  ringed: {
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
})

const STEP = 16
const STRIDE = 64

/** which side of a boundary is measured, and how, for either way it can move */
const AXIS = {
  x: {
    size: 'width',
    at: 'clientX',
    less: 'ArrowLeft',
    more: 'ArrowRight',
    lies: 'vertical',
  },
  y: {
    size: 'height',
    at: 'clientY',
    less: 'ArrowUp',
    more: 'ArrowDown',
    lies: 'horizontal',
  },
} as const

interface HandleProps {
  preference: LayoutShare
  /** which of its neighbours it sizes */
  sizes: 'before' | 'after'
  /** spoken name of the boundary */
  label: string
  title?: string | undefined
  /** it shows itself only under the pointer */
  quiet?: boolean
  xstyle?: stylex.StyleXStyles
}

/** the boundary beside a column, which sizes that column */
export function ColumnHandle({
  column,
  ...rest
}: Omit<HandleProps, 'sizes'> & {
  /** which of its neighbours it sizes */
  column: 'before' | 'after'
}) {
  return <Handle axis="x" sizes={column} {...rest} />
}

/** the boundary over or under a panel, which sizes that panel */
export function PanelHandle({
  panel,
  ...rest
}: Omit<HandleProps, 'sizes'> & {
  /** which of its neighbours it sizes */
  panel: 'before' | 'after'
}) {
  return <Handle axis="y" sizes={panel} {...rest} />
}

function Handle({
  axis,
  preference,
  sizes,
  label,
  title,
  quiet = false,
  xstyle,
}: HandleProps & { axis: 'x' | 'y' }) {
  const { size, at, less, more, lies } = AXIS[axis]
  const across = axis === 'x'
  const { min, max } = layoutPreferenceSpec[preference]
  const seat = useRef<HTMLDivElement | null>(null)
  const grab = useRef<{ from: number; size: number; moved: boolean } | null>(null)
  const [held, setHeld] = useState(false)
  const [large, setLarge] = useState<number | null>(null)
  const hydrating = useHydrating()
  const sized = () => {
    const beside =
      sizes === 'before' ? seat.current?.previousElementSibling : seat.current?.nextElementSibling
    return beside instanceof HTMLElement ? beside : null
  }
  const sizeOf = (element: HTMLElement) => Math.round(element.getBoundingClientRect()[size])
  // said to whoever moves it by ear; the layout has no use for it
  useLayoutEffect(() => {
    const element = sized()
    if (element === null) return
    const watch = new ResizeObserver(() => setLarge(sizeOf(element)))
    watch.observe(element)
    return () => watch.disconnect()
    // the neighbour is the same for as long as this stands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /** along the way it moves it grows on one side of the boundary and shrinks on the other */
  const toward = sizes === 'before' ? 1 : -1
  const release = (keep: boolean) => {
    const from = grab.current
    if (from === null) return
    grab.current = null
    setHeld(false)
    const element = sized()
    if (element === null) return
    // what it came to, which may be less than was asked of it
    const reached = sizeOf(element)
    if (keep && from.moved) setLayoutPreference(preference, reached)
    element.style.removeProperty(size)
  }
  /** goes there in a movement rather than a jump, where that is wanted */
  const settle = (next: number | null) => {
    const element = sized()
    if (element === null) return
    const before = sizeOf(element)
    setLayoutPreference(preference, next)
    const after = sizeOf(element)
    if (before === after || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    element.animate([{ [size]: `${String(before)}px` }, { [size]: `${String(after)}px` }], {
      duration: 180,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    })
  }
  return (
    <div ref={seat} {...stylex.props(styles.seat, across ? styles.seatX : styles.seatY, xstyle)}>
      <button
        type="button"
        role="separator"
        aria-orientation={lies}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={large ?? undefined}
        title={title}
        disabled={hydrating}
        data-column={preference}
        onPointerDown={(event) => {
          const element = sized()
          if (event.button !== 0 || element === null) return
          grab.current = { from: event[at], size: sizeOf(element), moved: false }
          setHeld(true)
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const from = grab.current
          const element = sized()
          if (from === null || element === null) return
          const by = (event[at] - from.from) * toward
          if (by !== 0) from.moved = true
          const next = Math.min(max, Math.max(min, from.size + by))
          element.style[size] = `${String(next)}px`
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
            event.key === less
              ? sizeOf(element) - step * toward
              : event.key === more
                ? sizeOf(element) + step * toward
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
        {...stylex.props(
          styles.handle,
          across ? styles.handleX : styles.handleY,
          styles.ringed,
          stylex.defaultMarker(),
        )}
      >
        <span
          aria-hidden
          {...stylex.props(
            styles.rule,
            across ? styles.ruleX : styles.ruleY,
            held && styles.ruleHeld,
          )}
        />
        <span
          aria-hidden
          {...stylex.props(
            styles.grip,
            across ? styles.gripX : styles.gripY,
            quiet && styles.gripQuiet,
            held && styles.gripHeld,
          )}
        />
      </button>
    </div>
  )
}
