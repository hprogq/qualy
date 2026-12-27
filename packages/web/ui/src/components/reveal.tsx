'use client'

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'

import * as stylex from '@stylexjs/stylex'
import { clsx } from 'clsx'

import { useEnters } from '../hooks/use-enters.ts'
import { useHydrating } from '../hooks/use-hydrating.ts'
import { useLingering } from '../hooks/use-lingering.ts'
import { useStill } from '../hooks/use-still.ts'

// How a part of a page comes, goes and changes its size.
//
// All of it is the stylesheet's to play: these say when, and which way. An
// animation library did it before, some forty kilobytes of script that every
// page of the product waited for so that a handful of them could fade.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const SETTLE = 'cubic-bezier(0.22, 0.61, 0.36, 1)'

const fade = stylex.keyframes({ from: { opacity: 0 } })
const rise = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(8px)' } })
const arrive = stylex.keyframes({
  from: { opacity: 0, transform: 'translate(var(--drill-x, 0), var(--drill-y, 0))' },
})
const appear = stylex.keyframes({
  from: { opacity: 0, transform: 'translateY(12px) scale(0.98)' },
})
const vanish = stylex.keyframes({ to: { opacity: 0, transform: 'translateY(8px) scale(0.98)' } })
const fadeOut = stylex.keyframes({ to: { opacity: 0 } })
const FOLDED = 'inset(-8px -8px -8px calc(100% - var(--unfold-from, 36px)) round 18px)'
const OPENED = 'inset(-8px -8px -8px -8px round 18px)'
const unfold = stylex.keyframes({
  from: { opacity: 0, clipPath: FOLDED },
  to: { opacity: 1, clipPath: OPENED },
})
const fold = stylex.keyframes({
  from: { opacity: 1, clipPath: OPENED },
  to: { opacity: 0, clipPath: FOLDED },
})

const styles = stylex.create({
  reveal: {
    animationName: { default: rise, [REDUCE]: 'none' },
    animationDuration: '240ms',
    animationTimingFunction: 'ease-out',
    animationFillMode: 'backwards',
  },
  flat: { animationName: { default: fade, [REDUCE]: 'none' } },
  after: (delay: string) => ({ animationDelay: delay }),
  // ---- as tall as what is in it ----
  resizing: {
    overflow: 'hidden',
    transitionProperty: 'height',
    transitionDuration: { default: '200ms', [REDUCE]: '0s' },
    transitionTimingFunction: SETTLE,
  },
  // ---- one screen of the same kind after another ----
  // The viewport stays still; clipping the translated pane itself would
  // still let its transformed bounds enlarge the parent scrollport.
  viewport: { overflowX: 'clip', minWidth: 0, display: 'flex', flexDirection: 'column' },
  pane: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
  },
  // asked for less motion: the travel goes, the crossfade stays, because an
  // instant swap is the thing that loses the reader
  arrives: {
    animationName: { default: arrive, [REDUCE]: fade },
    animationDuration: '200ms',
    animationTimingFunction: SETTLE,
    animationFillMode: 'backwards',
  },
  // ---- something that comes and goes where it stands ----
  appears: {
    animationName: { default: appear, [REDUCE]: 'none' },
    animationDuration: '180ms',
    animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  vanishes: {
    animationName: { default: vanish, [REDUCE]: fadeOut },
    animationDuration: '180ms',
    animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    animationFillMode: 'forwards',
    pointerEvents: 'none',
  },
  // ---- something that opens out of the key that asked for it ----
  unfolds: {
    animationName: { default: unfold, [REDUCE]: fade },
    animationDuration: { default: '220ms', [REDUCE]: '120ms' },
    animationTimingFunction: SETTLE,
    animationFillMode: 'backwards',
  },
  folds: {
    animationName: { default: fold, [REDUCE]: fadeOut },
    animationDuration: { default: '140ms', [REDUCE]: '80ms' },
    animationTimingFunction: 'ease-in',
    animationFillMode: 'forwards',
    pointerEvents: 'none',
  },
})

/** Play an entrance only for content added to an already interactive page. */
export function useEntryMotion(): boolean {
  const enters = useEnters()
  return !useStill() && enters
}

/** A short fade and lift for newly opened screen content. */
export function Reveal({
  className,
  delay = 0,
  lift = true,
  enter = true,
  children,
}: {
  className?: string
  /** in seconds */
  delay?: number
  /** Disable translation when a descendant needs viewport positioning. */
  lift?: boolean
  /** Retain the screen's entrance decision while its delayed body arrives. */
  enter?: boolean
  children: ReactNode
}) {
  const enters = useEnters()
  const [plays] = useState(enters && enter)
  const sx = stylex.props(
    plays && styles.reveal,
    plays && !lift && styles.flat,
    plays && delay > 0 && styles.after(`${String(delay)}s`),
  )
  return (
    <div data-reveal="" {...sx} className={clsx(sx.className, className)}>
      {children}
    </div>
  )
}

// A box that follows its own content's height instead of snapping to it.
//
// For a region whose content is replaced by something a different size - a
// heading band that hands over to the heading of whatever was opened. Left
// alone it would jump, and everything below it with it; reserving the taller
// of the two would leave a hole under the shorter one. So it travels the
// difference, in the same beat as whatever replaced the content.
export function Resizing({ className, children }: { className?: string; children: ReactNode }) {
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  const [height, setHeight] = useState<number | null>(null)

  useEffect(() => {
    if (content === null) return
    const measure = () => setHeight(content.getBoundingClientRect().height)
    const watch = new ResizeObserver(measure)
    watch.observe(content)
    measure()
    return () => watch.disconnect()
  }, [content])

  const sx = stylex.props(styles.resizing)
  return (
    <div
      className={clsx(sx.className, className)}
      style={{ ...sx.style, ...(height === null ? {} : { height }) }}
    >
      <div ref={setContent}>{children}</div>
    </div>
  )
}

// Opening one row of a list, coming back out of it, and stepping along.
//
// A detail reached from a list is not somewhere else in the product, and a
// plain fade says it is: two unrelated screens, one replaced by the other.
// So the move itself is drawn. Going in and coming back are opposite
// sideways pushes; stepping to the next or previous of the same kind of
// thing is a shorter move up or down the same stack. `none` is for a change
// the reader caused without navigating - a save that lands on the thing they
// were already looking at should not perform an arrival.
//
// Which move it was is the caller's to say, not something to infer: the same
// two screens can be reached by going in, stepping along, or not moving at
// all, and only whoever changed the screen knows which happened.
export type DrillMove = 'in' | 'out' | 'next' | 'previous' | 'none'

/** how far the arriving screen starts from where it settles */
const OFFSET: Record<Exclude<DrillMove, 'none'>, CSSProperties> = {
  in: { '--drill-x': '26px' } as CSSProperties,
  out: { '--drill-x': '-26px' } as CSSProperties,
  next: { '--drill-y': '18px' } as CSSProperties,
  previous: { '--drill-y': '-18px' } as CSSProperties,
}

/** one screen; the way it came is settled as it is put there */
function Pane({ move, children }: { move: DrillMove; children: ReactNode }) {
  const hydrating = useHydrating()
  const [came] = useState<DrillMove>(hydrating ? 'none' : move)
  const sx = stylex.props(styles.pane, came !== 'none' && styles.arrives)
  return (
    <div {...sx} style={{ ...sx.style, ...(came === 'none' ? {} : OFFSET[came]) }}>
      {children}
    </div>
  )
}

export function Drill({
  move,
  drillKey,
  className,
  children,
}: {
  /** which way the reader went to get here; `none` swaps without an arrival */
  move: DrillMove
  /** changes when the screen does, the way a route would */
  drillKey: string
  className?: string
  children: ReactNode
}) {
  // Only what arrives is drawn. The screen being left is gone in the same
  // commit, which is what keeps the two out of each other's way: held on
  // screen together they show through one another and fight over how tall
  // the page is, and held apart in sequence the arriving screen does not
  // exist yet - so anything it is expected to fill, a heading band it
  // renders into, sits empty for the length of the exit. The direction it
  // comes from is enough to say which way the reader went.
  return (
    <div className={clsx(stylex.props(styles.viewport).className, className)}>
      <Pane key={drillKey} move={move}>
        {children}
      </Pane>
    </div>
  )
}

/** what is on the page for as long as it takes to go, and whether it came onto it */
const useStay = (show: boolean, ms: number, onGone?: () => void) => {
  const [there, setThere] = useState(show)
  // what was there from the start did not come
  const [came, setCame] = useState(false)
  if (show && !there) {
    setThere(true)
    setCame(true)
  }
  const gone = useRef(onGone)
  useEffect(() => {
    gone.current = onGone
  })
  useEffect(() => {
    if (show || !there) return
    const timer = window.setTimeout(() => {
      setThere(false)
      gone.current?.()
    }, ms)
    return () => window.clearTimeout(timer)
  }, [show, there, ms])
  return { there: there || show, came, leaving: there && !show }
}

// Something that comes and goes where it stands: a bar that offers to undo,
// a strip that says what just happened.
//
// Not a dialog and not a toast - it belongs to the screen it is on and to a
// moment that ends. It is held for as long as it takes to go, as it last was,
// so the going is drawn too; without that the thing simply is not there any
// more, which reads as a glitch.
export function Appear({
  show,
  className,
  children,
}: {
  show: boolean
  className?: string
  children: ReactNode
}) {
  const { there, came, leaving } = useStay(show, 180)
  const drawn = useLingering(show ? children : null)
  if (!there) return null
  const sx = stylex.props(came && !leaving && styles.appears, leaving && styles.vanishes)
  return (
    <div {...sx} inert={leaving} className={clsx(sx.className, className)}>
      {drawn}
    </div>
  )
}

/**
 * Something that opens out of the control that asked for it, and folds back
 * into it.
 *
 * A search behind a glyph at the end of a row: pressed, the field grows
 * leftwards out of where the glyph stood rather than appearing whole in the
 * row, and closed it shrinks back there rather than vanishing. `from` is the
 * width the glyph took, which is where the opening starts and the closing
 * ends; `onClosed` says the fold has finished.
 *
 * Closing, it is taken out of the row's flow at once and folds on top of
 * it, so whatever the row held before - a title, the glyph - is back the
 * moment the close is pressed rather than after a gap. The row it sits in
 * must be positioned, which is what the fold is placed against.
 *
 * The clip ends past the box on every side: ending at its edge, it stayed
 * and cut the field's own border and focus ring there.
 */
export function Unfold({
  show,
  onClosed,
  from = 36,
  className,
  children,
}: {
  show: boolean
  onClosed?: () => void
  from?: number
  className?: string
  children: ReactNode
}) {
  const { there, came, leaving } = useStay(show, 140, onClosed)
  // where it stood in the row, for as long as it is folding over it
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [seat, setSeat] = useState<CSSProperties>({})
  useEffect(() => {
    if (box === null) return
    const measure = () => {
      if (getComputedStyle(box).position === 'absolute') return
      setSeat({
        position: 'absolute',
        top: box.offsetTop,
        left: box.offsetLeft,
        width: box.offsetWidth,
        height: box.offsetHeight,
      })
    }
    const watch = new ResizeObserver(measure)
    watch.observe(box)
    return () => watch.disconnect()
  }, [box])
  if (!there) return null
  const sx = stylex.props(came && !leaving && styles.unfolds, leaving && styles.folds)
  return (
    <div
      ref={setBox}
      {...sx}
      inert={leaving}
      className={clsx(sx.className, className)}
      style={
        {
          ...sx.style,
          '--unfold-from': `${String(from)}px`,
          ...(leaving ? seat : {}),
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}
