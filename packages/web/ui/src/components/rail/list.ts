import { type RefObject, useLayoutEffect, useRef } from 'react'

import { bringClear, useFadedEnds } from '../../hooks/use-faded-ends.ts'
import { useSlidingMark } from '../../hooks/use-sliding-mark.ts'

// What the list of any rail does: the paper under the open entry goes over to
// the next one as it is pressed, and where there are more of them than there is
// room for, the ends fade out and the open one stays in sight.

const MARK = '[data-rail-mark]'

/** the paper under the open entry, and not the one that is on its way to it */
const openIn = (rail: Element) => rail.querySelector(`${MARK}:not([data-slot])`)

export const bringOpen = (rail: Element, behavior?: ScrollBehavior): void => {
  const open = openIn(rail)
  const list = open?.closest('nav')
  if (open != null && list != null) bringClear(list, open, behavior)
}

const useOpenInSight = (list: RefObject<HTMLElement | null>, off: boolean): void => {
  const last = useRef<Element | null>(null)
  // asked after every render: which is open is told by the page, whoever changed it
  useLayoutEffect(() => {
    const room = list.current
    if (off || room === null) return
    const open = openIn(room)
    const before = last.current
    last.current = open
    if (open === before || open === null) return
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

export const useRailList = (
  list: RefObject<HTMLElement | null>,
  { chosen, scrolls }: { /** the open entry */ chosen: string; scrolls: boolean },
): void => {
  useFadedEnds(list, !scrolls)
  useOpenInSight(list, !scrolls)
  useSlidingMark(list, { chosen, mark: MARK, whole: true })
}
