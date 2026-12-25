import { expect } from 'vitest'

/**
 * The room the shell keeps for its bar at the foot of a phone is padding of
 * what scrolls. It comes after the page only where the page has grown with
 * what it holds; one held to the window's height runs out under the bar.
 */
export const clearsTheBar = async (scroller: Element, last: () => Element) => {
  const room = 56
  ;(scroller as HTMLElement).style.paddingBottom = `${String(room)}px`
  scroller.scrollTop = scroller.scrollHeight
  await new Promise((resolve) => requestAnimationFrame(resolve))
  expect(scroller.scrollTop).toBeGreaterThan(0)
  expect(last().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    scroller.getBoundingClientRect().bottom - room + 1,
  )
}
