import { type RefObject, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { bringClear, useFadedEnds } from '../../hooks/use-faded-ends.ts'
import { useHydrating } from '../../hooks/use-hydrating.ts'
import { useSlidingMark } from '../../hooks/use-sliding-mark.ts'
import { ends } from '../../theme/ends.stylex.ts'

// What the list of any rail does: the paper under the open entry goes over to
// the next one as it is pressed, and where there are more of them than there is
// room for, the ends fade out and the open one stays in sight.

const MARK = '[data-rail-mark]'

// A list begins with its open entry in sight, before there is any script on the
// page: for a moment it can rest nowhere else, and from then on wherever it is
// taken. The mark under that entry says that this is the place (`railOpen`).
const begins = stylex.keyframes({
  from: { scrollSnapType: 'y mandatory' },
  to: { scrollSnapType: 'y mandatory' },
})

// Its ends are faded from the first frame on as well, by the browsers that can
// tie that to the scrolling themselves, until `useFadedEnds` sees to it.
const CAN = '@supports (animation-timeline: scroll(self y))'
const above = stylex.keyframes({ to: { [ends.above]: '44px' } })
const below = stylex.keyframes({ from: { [ends.below]: '44px' } })

const styles = stylex.create({
  scrolls: {
    minHeight: 0,
    flexShrink: 1,
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'none',
    '::-webkit-scrollbar': { display: 'none' },
    // clear of what fades at either end (hooks/use-faded-ends.ts)
    scrollPaddingBlock: 44,
    // for the first and the last to turn into the paper as any other does
    paddingBlockStart: 12,
    paddingBlockEnd: 12,
    maskImage: {
      default: null,
      [CAN]: `linear-gradient(to bottom, transparent, #000 ${ends.above}, #000 calc(100% - ${ends.below}), transparent)`,
    },
    animationName: { default: begins, [CAN]: `${begins}, ${above}, ${below}` },
    animationDuration: { default: '100ms', [CAN]: '100ms, auto, auto' },
    animationTimingFunction: 'linear',
    animationFillMode: { default: 'none', [CAN]: 'none, both, both' },
    animationTimeline: { default: null, [CAN]: 'auto, scroll(self y), scroll(self y)' },
    animationRange: { default: null, [CAN]: 'normal, 0px 44px, calc(100% - 44px) 100%' },
  },
  open: { scrollSnapAlign: 'end' },
})

/** worn by the paper under the open entry */
export const railOpen: StyleXStyles = styles.open

/** the paper under the open entry, and not the one that is on its way to it */
const openIn = (rail: Element) => rail.querySelector(`${MARK}:not([data-slot])`)

export const bringOpen = (rail: Element, behavior?: ScrollBehavior): void => {
  const open = openIn(rail)
  const list = open?.closest('nav')
  if (open != null && list != null) bringClear(list, open, behavior)
}

const useOpenInSight = (list: RefObject<HTMLElement | null>, off: boolean): void => {
  const last = useRef<Element | null>(null)
  const hydrating = useHydrating()
  // asked after every render: which is open is told by the page, whoever changed it
  useLayoutEffect(() => {
    const room = list.current
    if (off || room === null) return
    const open = openIn(room)
    const before = last.current
    last.current = open
    // what a server drew has begun there, and may have been scrolled since
    if (open === before || open === null || hydrating) return
    // the first one is found there; for its place alone nothing is laid out ahead of the frame
    if (before === null) requestAnimationFrame(() => bringOpen(room))
    else
      bringOpen(
        room,
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      )
  })
  // a room that gets lower takes it out of sight as well, unless a reader had
  useLayoutEffect(() => {
    const room = list.current
    if (off || room === null) return
    let tall = 0
    const sizes = new ResizeObserver(() => {
      const before = tall
      tall = room.clientHeight
      const open = tall < before ? openIn(room) : null
      if (open === null) return
      const end = open.getBoundingClientRect().bottom - room.getBoundingClientRect().top
      if (end > 0 && end <= before) bringOpen(room)
    })
    sizes.observe(room)
    return () => sizes.disconnect()
  }, [list, off])
}

/** what it hands back is worn by the list */
export const useRailList = (
  list: RefObject<HTMLElement | null>,
  { chosen, scrolls }: { /** the open entry */ chosen: string; scrolls: boolean },
): StyleXStyles => {
  useFadedEnds(list, !scrolls)
  useOpenInSight(list, !scrolls)
  useSlidingMark(list, { chosen, mark: MARK, whole: true })
  // `animation-range` is not among the properties StyleX has a type for
  return scrolls && (styles.scrolls as StyleXStyles)
}
