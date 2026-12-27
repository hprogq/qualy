import { expect } from 'vitest'

/** what is read by scrolling on a phone: the sheet of a page, or the page where it has none */
export const scrollerIn = (shell: Element): HTMLElement =>
  [...shell.querySelectorAll<HTMLElement>('[data-slot="folio-scroll"]')].find(
    (sheet) => getComputedStyle(sheet).overflowY === 'auto',
  ) ?? (shell as HTMLElement)

/**
 * The bar at the foot of a phone stands under what scrolls, and is no part of it:
 * the shell ends what it holds where its bar begins, and a page that fills the
 * room scrolls its sheet within that. So the last line is read to its end above
 * the bar, and not behind it.
 */
export const clearsTheBar = async (shell: Element, last: () => Element) => {
  const bar = 56
  const box = shell as HTMLElement
  box.style.flexGrow = '0'
  box.style.flexShrink = '0'
  box.style.flexBasis = 'auto'
  box.style.height = `${String(box.getBoundingClientRect().height - bar)}px`
  const scroller = scrollerIn(shell)
  const end = shell.getBoundingClientRect().bottom
  // on to its end for as long as more of it comes
  await expect
    .poll(() => {
      scroller.scrollTop = scroller.scrollHeight
      return last().getBoundingClientRect().bottom
    })
    .toBeLessThanOrEqual(end + 1)
  expect(scroller.scrollTop).toBeGreaterThan(0)
  expect(scroller.getBoundingClientRect().bottom).toBeLessThanOrEqual(end + 0.5)
}
