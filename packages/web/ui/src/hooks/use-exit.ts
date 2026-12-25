import { useEffect, useState } from 'react'

/**
 * A layer's presence, owning the exit the widget library cannot play.
 *
 * The library's transition machine never runs under these layers: entrances
 * are CSS insertion animations, so they also play for a layer that mounts
 * already open, and the library's duration is zero. Handed an exit duration
 * it would remount both of a layer's parts to play it - a fresh panel
 * replaying its entrance while the veil faded out, which is what a close
 * looked like. So the layer is held mounted for one exit beat after `open`
 * turns false - however the close arrived - and is marked closing for the
 * stylesheet to play the way out.
 *
 * It is always shown from an effect, the first time as well. The library
 * remembers what held the focus only when it sees itself open, so a layer
 * fetched when it was first asked for, and mounted open, would otherwise
 * leave its reader at the top of the page once it closed. And an effect runs
 * after the key that asked for the layer is done with: an Escape that brings
 * up a question must not be heard by the question.
 */
export function useExit(open: boolean, ms: number): { shown: boolean; closing: boolean } {
  const [shown, setShown] = useState(false)
  const [closing, setClosing] = useState(false)
  useEffect(() => {
    if (open) {
      setClosing(false)
      setShown(true)
      return
    }
    if (!shown) return
    // a reader who asked for less motion gets the instant close
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(false)
      return
    }
    setClosing(true)
    const timer = window.setTimeout(() => {
      setClosing(false)
      setShown(false)
    }, ms)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  return { shown, closing }
}
