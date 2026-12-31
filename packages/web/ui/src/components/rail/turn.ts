// A rail that is folded or unfolded, on its way from the one shape to the
// other. Its column narrows by itself; what stands in it - an icon with its
// name beside it, then under it - would be in another place from one frame to
// the next. Each of them goes over from where it was instead, the name to its
// other size, and what only one of the two shapes has comes in. Folded, a list is
// longer than it was: the open entry is brought into sight on the way.

import { bringOpen } from './list.ts'

const MOVE = { duration: 220, easing: 'cubic-bezier(0.3, 0.8, 0.2, 1)' } as const
const COME = { duration: 180, easing: 'ease-out' } as const
/** a rail that changes shape by how wide it is does so some frames after the press */
const FRAMES = 14

/** an icon, a name, a count; the paper under the open one; and what is over the entries */
const PARTS = '[data-rail-part], [data-rail-mark], [data-rail-heads] > *'

interface Stand {
  readonly box: DOMRect
  /** how large it is drawn: a name by its letters, whatever else by itself */
  readonly size: number
}

/** where it is seen: the words themselves, where they do not fill what they stand in */
const standing = (part: Element): Stand => {
  const own = part.getBoundingClientRect()
  // a name with a mark at the end of its line has no room at all while the rail
  // is as good as folded, and is one that is there all the same
  if (part.getClientRects().length === 0 || !part.matches('[data-rail-part="name"]'))
    return { box: own, size: own.height }
  const words = document.createRange()
  words.selectNodeContents(part)
  return {
    box: words.getBoundingClientRect(),
    size: Number.parseFloat(getComputedStyle(part).fontSize),
  }
}

const goOver = (part: Element, was: Stand, now: Stand): void => {
  if (now.box.width === 0) return
  if (was.box.width === 0) {
    part.animate([{ opacity: 0 }, { opacity: 1 }], COME)
    return
  }
  // its edge is a line, and stays one: it is drawn taller, and not stretched
  if (part.matches('[data-rail-mark]')) {
    const from = `${String(was.box.top - now.box.top)}px ${String(now.box.bottom - was.box.bottom)}px`
    part.animate([{ insetBlock: from }, { insetBlock: '0px 0px' }], MOVE)
    return
  }
  const x = now.box.left + now.box.width / 2
  const y = now.box.top + now.box.height / 2
  const own = part.getBoundingClientRect()
  const about = `${String(x - own.left)}px ${String(y - own.top)}px`
  const dx = was.box.left + was.box.width / 2 - x
  const dy = was.box.top + was.box.height / 2 - y
  part.animate(
    [
      {
        translate: `${String(dx)}px ${String(dy)}px`,
        scale: String(was.size / now.size),
        transformOrigin: about,
      },
      { translate: '0 0', scale: '1', transformOrigin: about },
    ],
    MOVE,
  )
}

/** called as the key is pressed, before the page has answered it */
export const turnRail = (rail: Element | null): void => {
  if (rail === null) return
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const parts = [...rail.querySelectorAll(PARTS)]
  let before = parts.map(standing)
  const look = (left: number) => {
    const now = parts.map(standing)
    const turned = now.some(
      ({ box }, at) =>
        Math.abs(box.top - before[at]!.box.top) > 2 ||
        (box.width === 0) !== (before[at]!.box.width === 0),
    )
    if (turned) {
      bringOpen(rail)
      if (still) return
      const there = parts.map(standing)
      parts.forEach((part, at) => goOver(part, before[at]!, there[at]!))
    } else if (left > 0) {
      before = now
      requestAnimationFrame(() => look(left - 1))
    }
  }
  requestAnimationFrame(() => look(FRAMES))
}
