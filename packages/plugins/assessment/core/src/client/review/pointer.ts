import { useContext } from 'react'
import { DrawnWidth, useMediaQuery } from '@qualy/ui/use-mobile'

// Which kind of pointer is reading this screen, and how a page moves for it.

/**
 * Whether this is a pointer that can hover and click precisely.
 *
 * Coarse pointers get the touch shape of every control: a decision is
 * chosen with a tap and sent with a press held down, because a thumb lands
 * where it did not mean to and a submission cannot be taken back except in
 * the five seconds after it. Fine pointers keep the keyboard - a tablet
 * with a keyboard attached still reports fine, which is the answer we want.
 */
export function useFinePointer(): boolean {
  // before the browser answers, a window as narrow as a phone is one
  const drawn = useContext(DrawnWidth)
  return useMediaQuery('(pointer: fine)', drawn === undefined || drawn.px >= 768)
}

/** how a scroll the reader did not ask for moves: at once, where they asked for less motion */
export const scrollMotion = (): ScrollBehavior =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto'
    : 'smooth'
