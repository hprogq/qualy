import { useEffect, useRef, useState, type RefObject } from 'react'
import { useFocusBack } from '../lib/use-focus-back.ts'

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
 * It is always shown from an effect, the first time as well. Until then
 * nothing of the layer is there, and whatever holds the focus is what asked
 * for it and is owed it back (lib/use-focus-back.ts). And an effect runs
 * after the key that asked for the layer is done with: an Escape that brings
 * up a question must not be heard by the question.
 */
export function useExit(
  open: boolean,
  ms: number,
  layer: RefObject<HTMLElement | null>,
): { shown: boolean; closing: boolean } {
  const [shown, setShown] = useState(false)
  const [closing, setClosing] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  useFocusBack(shown, opener, layer)
  useEffect(() => {
    if (open) {
      const at = document.activeElement
      if (!shown) opener.current = at instanceof HTMLElement && at !== document.body ? at : null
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
