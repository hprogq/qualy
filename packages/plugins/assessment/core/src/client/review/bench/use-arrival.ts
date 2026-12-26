import { useLayoutEffect } from 'react'
import { useEnters } from '@qualy/ui/use-enters'

const MS = 190
const ASIDE = 16

/**
 * A claim comes onto the bench from the side it lies on in the run: the next
 * one from the right, the one before from the left. What it is made of is
 * marked `data-arrives`; the bar over it and the keys under it stay where
 * they are.
 */
export const useArrival = (way: 1 | -1): void => {
  const enters = useEnters()
  useLayoutEffect(() => {
    if (!enters || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const part of document.querySelectorAll<HTMLElement>('[data-arrives]'))
      part.animate(
        [
          { opacity: 0, translate: `${String(way * ASIDE)}px 0` },
          { opacity: 1, translate: '0 0' },
        ],
        { duration: MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      )
    // once for each claim: the bench is built anew for the next
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
