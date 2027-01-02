// Where the pages of this document were left.
//
// Somebody who goes back to a page goes on where they were on it. The browser sees to
// that for what scrolls in the window. Here nothing does: a page scrolls under the
// bars of its shell, in the shell's <main> or, in the hand, in the sheet it is on
// (components/folio), and each of those is new to the browser or somebody else's.

/** what a page may scroll in */
const PORTS = '[data-slot="folio-scroll"], main'
/** so long a page is waited for that has yet to be as long as it was */
const WAITS_MS = 1500

/** how far down, by the step in the browser's history it was */
const left = new Map<string, number>()
let step: string | undefined
let page: string | undefined
/** whether anything has been scrolled since a page last began at its beginning */
let gone = false
/** lets go of a page that is waited for; none while nobody waits */
let letGo: (() => void) | undefined

const scrolls = (part: HTMLElement) =>
  part.scrollHeight > part.clientHeight &&
  ['auto', 'scroll'].includes(getComputedStyle(part).overflowY)

const portOf = (): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>(PORTS)].find(scrolls)

/** puts the page back as far as it was, as soon as it is that long again */
const putBack = (top: number) => {
  let frame: number | undefined
  const until = performance.now() + WAITS_MS
  const put = () => {
    const port = portOf()
    const long = port !== undefined && port.scrollHeight - port.clientHeight >= top - 1
    if (!long && performance.now() < until) {
      frame = requestAnimationFrame(put)
      return
    }
    // or as far down as it goes by now
    if (port !== undefined) port.scrollTop = top
    letGo?.()
  }
  // whoever moves it in the meantime has begun to read
  const moved = ['wheel', 'pointerdown', 'keydown'] as const
  letGo = () => {
    letGo = undefined
    if (frame !== undefined) cancelAnimationFrame(frame)
    for (const event of moved) window.removeEventListener(event, here, true)
  }
  const here = letGo
  for (const event of moved) window.addEventListener(event, here, { capture: true, passive: true })
  // once everything on the page has said where it begins, and before it is painted
  queueMicrotask(put)
}

/** said of every address as it comes on screen, with how it came there (trail.ts) */
export const arrived = (how: 'POP' | 'PUSH' | 'REPLACE', key: string, pathname: string): void => {
  letGo?.()
  const [from, another] = [page, page !== undefined && page !== pathname]
  step = key
  page = pathname
  const top = how === 'POP' ? (left.get(key) ?? 0) : 0
  if (top > 0) putBack(top)
  // the frame around two pages is one: the next begins at its beginning
  // - where the one before was scrolled at all: to look for what scrolls is to
  // have the whole of the new page laid out, which has only just been put there
  else if (from !== undefined && another && gone) {
    gone = false
    const port = portOf()
    if (port !== undefined) port.scrollTop = 0
  }
}

/** hears every page being scrolled, for as long as the document is there */
export const keepPlaces = (): (() => void) => {
  const scrolled = ({ target }: Event) => {
    if (!(target instanceof HTMLElement) || !target.matches(PORTS)) return
    gone ||= target.scrollTop > 0
    if (step !== undefined && letGo === undefined) left.set(step, target.scrollTop)
  }
  document.addEventListener('scroll', scrolled, { capture: true, passive: true })
  return () => document.removeEventListener('scroll', scrolled, true)
}
