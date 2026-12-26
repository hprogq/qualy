import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'

// Where the reader left the window a decision is said in. It opens over the
// key it was asked for with, so there are two places, one at each end of the
// foot; either is kept on this device, and none kept is that corner itself.

export type WindowEnd = 'start' | 'end'

const KEPT: Readonly<Record<WindowEnd, string>> = {
  start: 'qualy.review-window-start',
  end: 'qualy.review-window',
}
const EDGE = 8

export interface Spot {
  readonly x: number
  readonly y: number
}
const HOME: Spot = { x: 0, y: 0 }

const read = (end: WindowEnd): Spot => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT[end]) ?? 'null') as Partial<Spot> | null
    return typeof kept?.x === 'number' && typeof kept.y === 'number'
      ? { x: kept.x, y: kept.y }
      : HOME
  } catch {
    return HOME
  }
}
const write = (end: WindowEnd, spot: Spot) => {
  try {
    if (spot.x === 0 && spot.y === 0) localStorage.removeItem(KEPT[end])
    else localStorage.setItem(KEPT[end], JSON.stringify(spot))
  } catch {
    // a browser that keeps nothing keeps it for as long as the page is open
  }
}

/** the farthest it may go and still be all there, given where it stands now */
interface Reach {
  readonly from: Spot
  readonly least: Spot
  readonly most: Spot
}

export const useSpot = (end: WindowEnd) => {
  const [spot, setSpot] = useState<Spot>(HOME)
  // read once the page is up: the html a server drew has it in its corner
  useEffect(() => setSpot(read(end)), [end])
  const grip = useRef<Reach | null>(null)
  const now = useRef(spot)
  now.current = spot
  /** it is on its way back to its corner, which it is seen to go to */
  const [gliding, setGliding] = useState(false)
  const within = (reach: Reach, event: PointerEvent): Spot => {
    const hold = (axis: 'x' | 'y', at: number) =>
      Math.round(Math.max(reach.least[axis], Math.min(reach.most[axis], at - reach.from[axis])))
    return { x: hold('x', event.clientX), y: hold('y', event.clientY) }
  }
  return {
    end,
    spot,
    /**
     * Brings it back inside the room where it stands out of it: it was left
     * there in a larger window, or has grown since. Where it was put is kept
     * as it was put.
     */
    fit: useCallback((window: HTMLElement) => {
      const box = window.getBoundingClientRect()
      const room = window.closest('[data-bench]')?.getBoundingClientRect()
      if (room === undefined || grip.current !== null) return
      // whole pixels, and always to the inner side of the edge
      const by = (least: number, from: number, to: number, most: number) =>
        from < least
          ? Math.ceil(least - from)
          : to > most
            ? Math.max(Math.floor(most - to), Math.ceil(least - from))
            : 0
      const x = by(room.left + EDGE, box.left, box.right, room.right - EDGE)
      const y = by(room.top + EDGE, box.top, box.bottom, room.bottom - EDGE)
      if (x !== 0 || y !== 0) setSpot((at) => ({ x: at.x + x, y: at.y + y }))
    }, []),
    moved: spot.x !== 0 || spot.y !== 0,
    gliding,
    reset: useCallback(() => {
      setGliding(true)
      setSpot(HOME)
      write(end, HOME)
    }, [end]),
    /** it has arrived */
    settled: useCallback(() => setGliding(false), []),
    /** the handlers of the bar it is taken by; `room` is what it stays inside */
    grip: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || (event.target as Element).closest('button') !== null) return
        const box = event.currentTarget.closest('[role="dialog"]')?.getBoundingClientRect()
        const room = event.currentTarget.closest('[data-bench]')?.getBoundingClientRect()
        if (box === undefined || room === undefined) return
        setGliding(false)
        const at = now.current
        grip.current = {
          from: { x: event.clientX - at.x, y: event.clientY - at.y },
          least: { x: room.left + EDGE - (box.left - at.x), y: room.top + EDGE - (box.top - at.y) },
          most: {
            x: room.right - EDGE - (box.right - at.x),
            y: room.bottom - EDGE - (box.bottom - at.y),
          },
        }
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (grip.current !== null) setSpot(within(grip.current, event))
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => {
        if (grip.current === null) return
        const next = within(grip.current, event)
        grip.current = null
        setSpot(next)
        write(end, next)
      },
      onPointerCancel: () => {
        grip.current = null
        write(end, now.current)
      },
    },
  }
}

export type WindowSpot = ReturnType<typeof useSpot>
