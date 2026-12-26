import { useCallback, useEffect, useRef } from 'react'

/**
 * Lets go of a control that only has the focus because it was pressed.
 *
 * A page with keys of its own is used with both hands: something is pressed,
 * then a letter typed. To the browser the letter means that the keyboard has
 * taken over, and it draws the ring around whatever was pressed last - a tab,
 * a whole column - though nobody is going through the page by its controls.
 * Where the keyboard did bring the focus somewhere, it stays there, and so
 * does its ring.
 */
export function usePressedFocus(): () => void {
  const pressed = useRef<EventTarget | null>(null)
  useEffect(() => {
    let pressing = false
    const press = () => {
      pressing = true
    }
    const key = () => {
      pressing = false
    }
    const focus = ({ target }: FocusEvent) => {
      pressed.current = pressing ? target : null
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('focusin', focus, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('focusin', focus, true)
    }
  }, [])
  return useCallback(() => {
    const here = document.activeElement
    if (here instanceof HTMLElement && here === pressed.current) here.blur()
  }, [])
}
