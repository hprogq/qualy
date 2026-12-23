import { useEffect, useRef, type RefObject } from 'react'

/**
 * The focus back on what a layer was opened from, once the layer has shut,
 * unless somebody took it elsewhere on purpose.
 *
 * The widgets offer to do this and are told not to. They give the focus back
 * to what they saw focused as they opened, which is nothing for a layer that
 * was mounted open, and an Escape then left the keyboard nowhere. And they do
 * so a moment late whoever holds the focus by then: an action that shut its
 * layer to go to a field had the focus taken off that field again.
 */
export const useFocusBack = (
  opened: boolean,
  trigger: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
): void => {
  const was = useRef(opened)
  useEffect(() => {
    const shut = was.current && !opened
    was.current = opened
    if (!shut) return
    // a press outside moves the focus itself, after everything it is heard by
    const timer = setTimeout(() => {
      const at = document.activeElement
      if (at === null || at === document.body || layer.current?.contains(at) === true) {
        trigger.current?.focus({ preventScroll: true })
      }
    }, 10)
    return () => clearTimeout(timer)
  }, [opened, trigger, layer])
}
