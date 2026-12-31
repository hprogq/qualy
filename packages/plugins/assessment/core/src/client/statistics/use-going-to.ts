import { type RefObject, useEffect } from 'react'

/** how long the page is seen as it begins, before it goes on to the line */
const SEEN_MS = 180
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
/** whatever a reader does to go somewhere of their own accord */
const OWN_WAYS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * Takes the reader to the line somebody came to the page for, before their
 * eyes: a page that stood in the middle from the first looked cut off at its
 * top. Whoever goes somewhere themselves in the meantime is left alone.
 */
export const useGoingTo = (list: RefObject<HTMLElement | null>, sought: string): void => {
  useEffect(() => {
    if (sought === '') return
    const go = () => {
      leave()
      list.current
        ?.querySelector('[aria-current]')
        ?.scrollIntoView({ block: 'center', behavior: still() ? 'instant' : 'smooth' })
    }
    const later = setTimeout(go, still() ? 0 : SEEN_MS)
    const leave = () => {
      clearTimeout(later)
      for (const way of OWN_WAYS) window.removeEventListener(way, leave, true)
    }
    for (const way of OWN_WAYS)
      window.addEventListener(way, leave, { capture: true, passive: true })
    return leave
  }, [sought, list])
}
