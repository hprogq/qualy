import { useEffect, useState } from 'react'

/** how long a refresh may take before the page says it is refreshing */
export const REFRESH_NOTICE_AFTER = 180

/**
 * True once `active` has held for `ms`; false the moment it drops. For a
 * signal a fast answer would otherwise flash: a spinner that appears and
 * leaves inside eighty milliseconds says nothing but "something happened".
 */
export function useHeld(active: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!active) {
      setHeld(false)
      return
    }
    const timer = window.setTimeout(() => setHeld(true), ms)
    return () => window.clearTimeout(timer)
  }, [active, ms])
  return held
}
