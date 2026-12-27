import { type RefObject, useLayoutEffect } from 'react'

// The edge between the contents of a page and its sheet, on the way to another
// page.
//
// Contents are as wide as their lines ask, so the edge is not in one place on
// every page: from one to the next all that is right of it was somewhere else at
// once. It goes over instead. The page that comes is there with the press, whole,
// and begins with its edge where the one before had it: its contents are as wide
// as those were, and its sheet lies as far over as that puts it, and both go to
// where they belong. It is the page itself that moves and no picture of it, so it
// is read and pressed meanwhile, and whoever goes on before it is there has the
// next one begin where this one has got to.
//
// The sheet is not laid out anew on the way, only moved: a table or a chart would
// have to be made over again for every step of it. Both go by one number, for the
// one never to be ahead of the other.

/** as the rail beside it folds (@qualy/layout-default) */
const MOVE = { duration: 220, easing: 'cubic-bezier(0.3, 0.8, 0.2, 1)' } as const
const EDGE = '--q-page-edge'

/** a length that can be gone along, and not only be one or the other */
const known = (): void => {
  try {
    CSS.registerProperty({ name: EDGE, syntax: '<length>', inherits: true, initialValue: '0px' })
  } catch {
    // it is known already
  }
}

/** where the edge of the frame was that is being taken away, for the one put in its place with it */
let left: number | undefined

const partOf = (frame: HTMLElement, part: 'contents' | 'sheet') =>
  frame.querySelector<HTMLElement>(`:scope > [data-slot="folio-${part}"]`)

/** none for contents that are folded away, or that lie over the sheet */
const edgeOf = (frame: HTMLElement): number => {
  const contents = partOf(frame, 'contents')
  return contents === null || getComputedStyle(contents).position === 'absolute'
    ? 0
    : contents.getBoundingClientRect().width
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** brings the edge of a frame from where it was to where it belongs, and gives back what ends that */
const bring = (frame: HTMLElement, from: number): (() => void) | undefined => {
  const to = edgeOf(frame)
  const contents = partOf(frame, 'contents')
  const sheet = partOf(frame, 'sheet')
  if (contents === null || sheet === null || from === 0 || to === 0) return undefined
  if (Math.abs(from - to) < 1 || still()) return undefined
  known()
  const at = `var(${EDGE})`
  const looks = getComputedStyle(sheet)
  frame.style.setProperty(EDGE, `${String(to)}px`)
  contents.style.width = at
  contents.style.marginInlineEnd = `calc(${String(to)}px - ${at})`
  sheet.style.transform = `translateX(calc(${at} - ${String(to)}px))`
  // moved away from the far side of the paper, the sheet still reaches it
  if (from < to)
    sheet.style.boxShadow = `${looks.boxShadow}, ${String(to - from)}px 0 0 0 ${looks.backgroundColor}`
  const moves = frame.animate(
    [{ [EDGE]: `${String(from)}px` }, { [EDGE]: `${String(to)}px` }],
    MOVE,
  )
  let ended = false
  const there = () => {
    // called off, it had been seen to already, and what is on the frame by now is another's
    if (ended) return
    ended = true
    frame.style.removeProperty(EDGE)
    for (const own of ['width', 'margin-inline-end']) contents.style.removeProperty(own)
    for (const own of ['transform', 'box-shadow']) sheet.style.removeProperty(own)
  }
  moves.finished.then(there, there)
  return () => {
    there()
    moves.cancel()
  }
}

/** for the frame that contents and a sheet stand in, side by side */
export function usePageEdge(frame: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const here = frame.current
    if (here === null) return
    const from = left
    left = undefined
    const end = from === undefined ? undefined : bring(here, from)
    return () => {
      left = edgeOf(here)
      end?.()
      // one that comes later has nothing to do with this one
      queueMicrotask(() => {
        left = undefined
      })
    }
  }, [frame])
}
