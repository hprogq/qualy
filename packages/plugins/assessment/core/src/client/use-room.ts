import { useContext } from 'react'
import { DrawnWidth } from '@qualy/ui/use-mobile'
import { useWidthOf } from './use-width-of.ts'

/** a desk, for a page nobody drew ahead of the browser */
const DESK = 1440

/** how wide a page with its contents is in a window of so many pixels, beside the shell's rail, inside the edge of its paper */
const folioAt = (window: number) =>
  window >= 1280 ? window - 253 : window >= 768 ? window - 105 : window

/**
 * How much room a drawing has, for one that is laid out by it.
 *
 * It is measured once it stands. A server draws it before that, for the window
 * the browser said it has, and is told by `guess` what is left of a page that
 * wide: so the drawing that comes awake is the one that was sent, and nothing
 * in it takes another place. `beside` says whether the contents of the page
 * stand beside it.
 */
export function useRoom(
  guess: (page: number, beside: boolean) => number,
): [(node: HTMLElement | null) => void, number] {
  const window = useContext(DrawnWidth)?.px ?? DESK
  const [measure, measured] = useWidthOf()
  const page = folioAt(window)
  return [measure, measured === null || measured === 0 ? guess(page, page >= 900) : measured]
}
