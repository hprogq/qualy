import { type RefObject, useEffect, useLayoutEffect, useState } from 'react'

// How much room an account has to lay itself out in, and moving within it.

/** how far a group inside another one stands in from it */
export const INDENT = 14

/** the nearest ancestor that scrolls, or null when the window does */
export const scrollerOf = (from: HTMLElement | null): HTMLElement | null => {
  for (let at = from?.parentElement ?? null; at !== null; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if (overflowY === 'auto' || overflowY === 'scroll') return at
  }
  return null
}

export const stillMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** how wide the ledger's own seat is: its layout follows the room it has, not the window */
export function useSeatWidth(seat: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = seat.current
    if (element === null) return
    setWidth(element.getBoundingClientRect().width)
    const watch = new ResizeObserver(() => setWidth(element.getBoundingClientRect().width))
    watch.observe(element)
    return () => watch.disconnect()
  }, [seat])
  return width
}

/** how tall the window the ledger scrolls in is, for an outline that must fit inside it */
export function useViewportHeight(seat: RefObject<HTMLElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => {
    const box = scrollerOf(seat.current)
    const measure = () => setHeight(box === null ? window.innerHeight : box.clientHeight)
    measure()
    if (box === null) {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const watch = new ResizeObserver(measure)
    watch.observe(box)
    return () => watch.disconnect()
  }, [seat])
  return height
}
