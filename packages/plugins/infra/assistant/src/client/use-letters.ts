import { useEffect, useRef, useState } from 'react'
import { WET } from '@qualy/ui/markdown'
import { useStill } from '@qualy/ui/use-still'

/** what has come is caught up with in about this many seconds, however much of it there is */
const CATCHES_UP = 0.17
/** and no slower than this many letters a second */
const SLOWEST = 45
/** nothing new for this long, and the star stands at the end of what there is */
const PAUSED_MS = 700

export interface Letters {
  /** how many letters of the text are shown */
  readonly shown: number
  /** how far the edge is past the last of them: the end of a text dries as well */
  readonly beyond: number
  readonly paused: boolean
  /** all of it is there and dry */
  readonly dry: boolean
}

/**
 * A text as it is written, let out at an even pace: it comes in handfuls, and
 * is read as if it did not. It never falls behind for long, and what is there
 * when its reader comes stands there at once.
 */
export function useLetters(
  text: string,
  {
    whole,
    from,
    onShown,
  }: {
    /** nothing more comes */
    whole: boolean
    /** how much of it is shown already */
    from: number
    onShown?: (letters: number) => void
  },
): Letters {
  const still = useStill()
  const at = useRef(from)
  const length = useRef(text.length)
  length.current = text.length
  const told = useRef(onShown)
  told.current = onShown
  const end = whole ? text.length + WET : text.length
  const [edge, show] = useState(from)
  const [paused, pause] = useState(false)
  useEffect(() => {
    if (still) {
      at.current = end
      show(end)
      told.current?.(length.current)
      return
    }
    let last = performance.now()
    let frame = 0
    let waits = 0
    const go = (now: number) => {
      // a page that was out of sight goes on from where it is, and not at once
      const passed = Math.min(0.1, Math.max(0, now - last) / 1000)
      last = now
      const left = end - at.current
      at.current = Math.min(
        end,
        at.current + Math.max(SLOWEST * passed, left * (1 - Math.exp(-passed / CATCHES_UP))),
      )
      show(at.current)
      told.current?.(Math.min(length.current, Math.floor(at.current)))
      if (at.current < end) frame = requestAnimationFrame(go)
      else if (!whole) waits = window.setTimeout(() => pause(true), PAUSED_MS)
    }
    pause(false)
    if (at.current < end) frame = requestAnimationFrame(go)
    else if (!whole) waits = window.setTimeout(() => pause(true), PAUSED_MS)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(waits)
    }
  }, [end, whole, still])
  const shown = Math.min(text.length, Math.floor(edge))
  return {
    shown,
    beyond: Math.max(0, edge - shown),
    paused: paused && !whole,
    dry: whole && edge >= text.length + WET,
  }
}
