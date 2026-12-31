import { useEffect, useRef, type RefObject } from 'react'
import { focusBack, holdRing } from './focus-back.ts'

/** to the trigger, where the focus is nowhere or still in what has shut */
const giveBack = (
  trigger: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
): void => {
  const at = document.activeElement
  if (at === null || at === document.body || layer.current?.contains(at) === true)
    focusBack(trigger.current)
}

/**
 * The focus back on what a layer was opened from, once the layer has shut or
 * is gone from the page, unless somebody took it elsewhere on purpose.
 *
 * The widgets offer to do this and are told not to. They remember what held
 * the focus after they have started moving it, and on a page that takes long
 * enough to be drawn that is the layer itself: an Escape then left the
 * keyboard nowhere, as it did for a layer that was mounted open. And they
 * give it back a moment late whoever holds it by then: an action that shut
 * its layer to go to a field had the focus taken off that field again.
 */
export const useFocusBack = (
  opened: boolean,
  trigger: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
): void => {
  const standing = useRef(false)
  useEffect(() => {
    if (!opened) return
    standing.current = true
    // told not to, the widgets give it back at an Escape all the same, and at once
    const from = trigger.current
    const back = () => {
      if (from !== null) holdRing(from)
    }
    from?.addEventListener('focus', back)
    return () => {
      standing.current = false
      // a press outside moves the focus itself, after everything it is heard
      // by; and the layer may have been opened again before that
      setTimeout(() => {
        from?.removeEventListener('focus', back)
        if (!standing.current) giveBack(trigger, layer)
      }, 10)
    }
  }, [opened, trigger, layer])
}
