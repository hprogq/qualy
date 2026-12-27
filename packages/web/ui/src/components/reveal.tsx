import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import * as stylex from '@stylexjs/stylex'

import { clsx } from 'clsx'

import { useEnters } from '../hooks/use-enters.ts'
import { useHydrating } from '../hooks/use-hydrating.ts'

/** Play an entrance only for content added to an already interactive page. */
export function useEntryMotion(): boolean {
  const enters = useEnters()
  return useReducedMotion() !== true && enters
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
  delay?: number
  /** Disable translation when a descendant needs viewport positioning. */
  lift?: boolean
  /** Retain the screen's entrance decision while its delayed body arrives. */
  enter?: boolean
  children: ReactNode
}) {
  const animateEntry = useEntryMotion() && enter
  return (
    <motion.div
      data-reveal=""
      className={className}
      initial={animateEntry ? (lift ? { opacity: 0, y: 8 } : { opacity: 0 }) : false}
      animate={lift ? { opacity: 1, y: 0 } : { opacity: 1 }}
      transition={{ duration: 0.24, delay, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  )
}

/**
 * A band that slides to its new place rather than appearing in it.
 *
 * The row of sections under a page's own words belongs to the application,
 * but every page draws it again - so crossing from one page to the next it
 * is built from nothing, and any difference in where it lands reads as the
 * page jumping. Named, it is the SAME band to the animator whichever page
 * drew it, and the animator moves it from where it was to where it is now.
 *
 * Nothing moves for a reader who has asked for less motion: there the band
 * simply is where it is.
 */
export function Settling({
  name,
  className,
  children,
}: {
  /** the name that makes two drawings of it one band */
  name: string
  className?: string
  children: ReactNode
}) {
  const reduced = useReducedMotion() === true
  const hydrating = useHydrating()
  // A move only from a drawing that is on screen as this one arrives: the
  // page being left, replaced in the same commit. Arriving from a page that
  // had no band, or after a loading screen stood between the two, there is
  // nothing on screen to move FROM - and the animator, remembering where
  // some earlier drawing had been, slid the band in from there: from the
  // top of the page, or from below the fold as the page settled.
  //
  // And only that move. Once the band is where it belongs, anything else
  // that shifts it - the band's words arriving and taking another line -
  // puts it there at once rather than springing it down the page.
  const [moving, setMoving] = useState(() => !hydrating && (onScreen.get(name) ?? 0) > 0)
  useLayoutEffect(() => {
    onScreen.set(name, (onScreen.get(name) ?? 0) + 1)
    return () => {
      onScreen.set(name, (onScreen.get(name) ?? 1) - 1)
    }
  }, [name])
  useEffect(() => {
    if (!moving) return
    const done = setTimeout(() => setMoving(false), SETTLE_MS)
    return () => clearTimeout(done)
  }, [moving])
  return (
    <motion.div
      layoutId={reduced ? undefined : name}
      layout={reduced ? false : 'position'}
      className={className}
      transition={moving ? SLIDE : STILL}
      onLayoutAnimationComplete={() => setMoving(false)}
    >
      {children}
    </motion.div>
  )
}

const SLIDE = { type: 'spring', stiffness: 520, damping: 44, mass: 0.7 } as const
const STILL = { duration: 0 } as const
/** longer than the slide takes, for a move the animator never started */
const SETTLE_MS = 600

/** how many drawings of each band are on screen right now */
const onScreen = new Map<string, number>()

// A box that follows its own content's height instead of snapping to it.
//
// For a region whose content is replaced by something a different size - a
// heading band that hands over to the heading of whatever was opened. Left
// alone it would jump, and everything below it with it; reserving the taller
// of the two would leave a hole under the shorter one. So it travels the
// difference, in the same beat as whatever replaced the content.
export function Resizing({ className, children }: { className?: string; children: ReactNode }) {
  const reduced = useReducedMotion()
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

  return (
    <motion.div
      className={className}
      style={{ overflow: 'hidden' }}
      initial={false}
      animate={{ height: height ?? 'auto' }}
      transition={{ duration: reduced === true ? 0 : 0.2, ease: [0.22, 0.61, 0.36, 1] }}
    >
      <div ref={setContent}>{children}</div>
    </motion.div>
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
const OFFSET: Record<DrillMove, { axis: 'x' | 'y'; from: number }> = {
  in: { axis: 'x', from: 26 },
  out: { axis: 'x', from: -26 },
  next: { axis: 'y', from: 18 },
  previous: { axis: 'y', from: -18 },
  none: { axis: 'x', from: 0 },
}

interface Going {
  axis: 'x' | 'y'
  from: number
  fade: boolean
}

const drilling = {
  enter: (going: Going) => ({ opacity: going.fade ? 0 : 1, [going.axis]: going.from }),
  settled: { opacity: 1, x: 0, y: 0 },
}

const drillStyles = stylex.create({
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
})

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
  // asked for less motion: the travel goes, the crossfade stays, because an
  // instant swap is the thing that loses the reader
  const reduced = useReducedMotion() === true
  const hydrating = useHydrating()
  const going: Going =
    move === 'none'
      ? { ...OFFSET.none, fade: false }
      : reduced
        ? { ...OFFSET.none, fade: true }
        : { ...OFFSET[move], fade: true }

  // Only what arrives is drawn. The screen being left is gone in the same
  // commit, which is what keeps the two out of each other's way: held on
  // screen together they show through one another and fight over how tall
  // the page is, and held apart in sequence the arriving screen does not
  // exist yet - so anything it is expected to fill, a heading band it
  // renders into, sits empty for the length of the exit. The direction it
  // comes from is enough to say which way the reader went.
  return (
    <div className={clsx(stylex.props(drillStyles.viewport).className, className)}>
      <motion.div
        key={drillKey}
        custom={going}
        {...stylex.props(drillStyles.pane)}
        variants={drilling}
        initial={hydrating ? false : 'enter'}
        animate="settled"
        transition={{ duration: move === 'none' ? 0 : 0.2, ease: [0.22, 0.61, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </div>
  )
}

// Something that comes and goes where it stands: a bar that offers to undo,
// a strip that says what just happened.
//
// Not a dialog and not a toast - it belongs to the screen it is on and to a
// moment that ends. Wrapped in presence so the going is drawn too; without
// it the thing simply is not there any more, which reads as a glitch.
export function Appear({
  show,
  className,
  collapse = false,
  gap,
  children,
}: {
  show: boolean
  className?: string
  /**
   * Whether the room it takes goes with it.
   *
   * Fading alone leaves the space behind until the animation ends, and then
   * drops it all at once - everything below jumps up a line the moment the
   * fade finishes. Collapsing animates the height too, so the page closes
   * over it. Only for something in normal flow: on an absolutely positioned
   * element there is no room to give back.
   */
  collapse?: boolean
  /**
   * The gap of the flex or grid column it collapses in.
   *
   * A child folded to no height still has the column's gap on its far side,
   * and gives that back only when it is removed - the last few pixels of the
   * close then drop in one step. Named here, the fold draws the gap in with
   * it, so there is nothing left to drop.
   */
  gap?: number
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const still = reduced === true
  const folded = { height: 0, ...(gap === undefined ? {} : { marginTop: -gap }) }
  const open = { height: 'auto', ...(gap === undefined ? {} : { marginTop: 0 }) }
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          className={className}
          style={collapse ? { overflow: 'hidden' } : undefined}
          initial={{
            opacity: 0,
            ...(collapse ? folded : { y: still ? 0 : 12, scale: still ? 1 : 0.98 }),
          }}
          animate={{ opacity: 1, ...(collapse ? open : { y: 0, scale: 1 }) }}
          exit={{
            opacity: 0,
            ...(collapse ? folded : { y: still ? 0 : 8, scale: still ? 1 : 0.98 }),
          }}
          transition={{ duration: still ? 0 : 0.18, ease: [0.4, 0, 0.2, 1] }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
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
  const reduced = useReducedMotion() === true
  const folded = reduced
    ? { opacity: 0 }
    : {
        opacity: 0,
        clipPath: `inset(-8px -8px -8px calc(100% - ${String(from)}px) round 18px)`,
      }
  return (
    <AnimatePresence
      initial={false}
      mode="popLayout"
      {...(onClosed === undefined ? {} : { onExitComplete: onClosed })}
    >
      {show && (
        <motion.div
          key="unfold"
          className={className}
          initial={folded}
          animate={{ opacity: 1, clipPath: 'inset(-8px -8px -8px -8px round 18px)' }}
          exit={{ ...folded, transition: { duration: reduced ? 0.08 : 0.14, ease: 'easeIn' } }}
          transition={{ duration: reduced ? 0.12 : 0.22, ease: [0.22, 0.61, 0.36, 1] }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
