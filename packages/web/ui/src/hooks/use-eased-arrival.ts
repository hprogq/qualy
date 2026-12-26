import { type RefObject, useLayoutEffect, useRef } from 'react'

/**
 * A window that opened without its answer grows to it in a movement rather
 * than a jump. Only the arrival is eased: what somebody does in it afterwards
 * is answered at once.
 */
export function useEasedArrival(inside: RefObject<HTMLElement | null>, waits: boolean): void {
  const waited = useRef(waits)
  const tall = useRef<number | null>(null)
  useLayoutEffect(() => {
    const frame = inside.current?.closest<HTMLElement>('[data-slot="dialog-content"]') ?? null
    const before = tall.current
    const arrived = waited.current && !waits
    waited.current = waits
    tall.current = waits && frame !== null ? frame.offsetHeight : null
    if (!arrived || before === null || frame === null) return
    const after = frame.offsetHeight
    if (before === after || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    frame.animate(
      [
        { height: `${String(before)}px`, overflow: 'hidden' },
        { height: `${String(after)}px`, overflow: 'hidden' },
      ],
      { duration: 200, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
    )
  })
}
