import { useSyncExternalStore } from 'react'

const REDUCE = '(prefers-reduced-motion: reduce)'
const subscribe = (changed: () => void) => {
  const query = window.matchMedia(REDUCE)
  query.addEventListener('change', changed)
  return () => query.removeEventListener('change', changed)
}

/**
 * Whether the reader asks for less motion, as the browser says it now: a
 * setting changed while the page is open counts from then on. What only looks
 * different asks it in the styles; this is for what has to be done otherwise.
 */
export const useStill = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCE).matches,
    // nothing the server draws moves, whatever this says
    () => false,
  )
