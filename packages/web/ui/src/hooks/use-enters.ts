import { useState } from 'react'
import { useHydrating } from './use-hydrating.ts'

/**
 * Whether something comes onto a page that is there already, rather than with
 * the page itself. What the server drew stands still as the browser takes it
 * over; only what is added afterwards has an entrance. Whoever wants less
 * motion is asked about in the styles.
 */
export function useEnters(): boolean {
  const hydrating = useHydrating()
  const [enters] = useState(!hydrating)
  return enters
}
