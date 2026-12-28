import { useEffect, useRef, useState } from 'react'
import { READ_ALONG_MS } from './use-thread.ts'

/** a little longer than it takes for more to come, so that it never stands still in between */
const CATCHES_UP_MS = READ_ALONG_MS * 1.25

/**
 * A reply as it is being written. It comes in pieces, and is shown letter
 * after letter at the pace at which the next piece is due: what is there when
 * the reader comes stands there at once.
 */
export const useWritten = (text: string): string => {
  const [shown, show] = useState(text.length)
  const at = useRef(text.length)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      at.current = text.length
      show(text.length)
      return
    }
    // another reply, or one that was begun again
    const from = Math.min(at.current, text.length)
    const began = performance.now()
    let frame = requestAnimationFrame(function go(now) {
      const part = Math.min(1, (now - began) / CATCHES_UP_MS)
      at.current = Math.round(from + (text.length - from) * part)
      show(at.current)
      if (part < 1) frame = requestAnimationFrame(go)
    })
    return () => cancelAnimationFrame(frame)
  }, [text])
  return text.slice(0, shown)
}
