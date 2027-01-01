import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'

// Leading the floating panel by its head.
//
// It goes wherever the hand goes and comes to rest in the corner it is nearer
// to, or is thrown towards: there is nowhere it could be left where it would
// lie over the middle of a page or have to be fetched from. Where it is while
// it is led is the element's own, so that nothing is drawn again for it.

/** less than this is a press with a hand that is not quite still */
const STIRS = 5
/** how far on a throw carries it, in milliseconds of its last pace */
const CARRIES = 160
/** the edge of the window it keeps to */
const EDGE = 8

const within = (n: number, from: number, to: number) => Math.max(from, Math.min(to, n))

/** what the head listens to; nothing comes of it where the panel cannot be led */
export function useLeading(
  sheet: RefObject<HTMLElement | null>,
  /** whether it can be led as the window stands now */
  can: () => boolean,
  onRest: (side: 'left' | undefined) => void,
) {
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const onPointerDown = (down: PointerEvent<HTMLElement>) => {
    const panel = sheet.current
    if (down.button !== 0 || (down.target as HTMLElement).closest('input') || !panel || !can())
      return
    stop.current?.()
    const head = down.currentTarget
    const box = panel.getBoundingClientRect()
    let moved = false
    /** the last places of the hand, for its pace */
    let last: readonly { readonly x: number; readonly at: number }[] = []
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== down.pointerId) return
      const [x, y] = [e.clientX - down.clientX, e.clientY - down.clientY]
      if (!moved) {
        if (Math.hypot(x, y) < STIRS) return
        moved = true
        // from here on it is led, and no key under the hand is pressed for it
        head.setPointerCapture(e.pointerId)
        panel.style.transition = 'none'
      }
      last = [...last.filter(({ at }) => e.timeStamp - at < 80), { x: e.clientX, at: e.timeStamp }]
      const by = {
        x: within(x, EDGE - box.left, window.innerWidth - EDGE - box.right),
        y: within(y, EDGE - box.top, window.innerHeight - EDGE - box.bottom),
      }
      panel.style.translate = `${String(by.x)}px ${String(by.y)}px`
    }
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== down.pointerId) return
      stop.current?.()
      if (!moved) return
      const { left, width } = panel.getBoundingClientRect()
      const recent = last.find(({ at }) => e.timeStamp - at < 80)
      const pace = recent ? (e.clientX - recent.x) / Math.max(16, e.timeStamp - recent.at) : 0
      // the way back and the way to the corner run at one pace, as one straight line
      panel.style.removeProperty('transition')
      panel.style.removeProperty('translate')
      onRest(left + width / 2 + pace * CARRIES < window.innerWidth / 2 ? 'left' : undefined)
    }
    // a quick hand is out of the head before it is known that it leads
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stop.current = () => {
      stop.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }
  return { onPointerDown }
}
