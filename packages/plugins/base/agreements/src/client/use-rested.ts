import { useEffect, useState } from 'react'

/** how long nobody types or presses anything before they are asked something */
const RESTED = 1_500

/**
 * Whether the reader has left the keys and the pointer alone for a moment,
 * watched while something waits to be put in front of them. A window that
 * comes up under somebody's typing takes the rest of the word for an answer,
 * and breaks off what an input method was putting together.
 */
export const useRested = (wanted: boolean): boolean => {
  const [rested, setRested] = useState(false)
  useEffect(() => {
    if (!wanted) return
    let composing = false
    let pressed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!composing && !pressed && document.visibilityState === 'visible') setRested(true)
      }, RESTED)
    }
    const heard: Readonly<Record<string, () => void>> = {
      keydown: wait,
      input: wait,
      wheel: wait,
      touchmove: wait,
      visibilitychange: wait,
      compositionstart: () => void (composing = true),
      compositionend: () => {
        composing = false
        wait()
      },
      pointerdown: () => void (pressed = true),
      pointerup: () => {
        pressed = false
        wait()
      },
      pointercancel: () => {
        pressed = false
        wait()
      },
    }
    wait()
    const options = { capture: true, passive: true }
    for (const [name, on] of Object.entries(heard)) document.addEventListener(name, on, options)
    return () => {
      clearTimeout(timer)
      for (const [name, on] of Object.entries(heard)) {
        document.removeEventListener(name, on, options)
      }
      setRested(false)
    }
  }, [wanted])
  return wanted && rested
}
