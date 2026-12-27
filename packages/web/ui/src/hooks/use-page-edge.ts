import { type RefObject, useLayoutEffect } from 'react'

// The edge between the contents of a page and its sheet, on the way to another
// page.
//
// Contents are as wide as their lines ask, so the edge is not in one place on
// every page: from one to the next all that is right of it was somewhere else
// at once. It goes over instead. The page that comes begins with its edge where
// the one before had it, and the pictures of that one go along
// (@qualy/web-runtime/page-transition), so at any moment there is one edge and
// not two.
//
// Nothing is laid out on the way: each part is stretched by the little there is
// between the two places, by which the far side of the sheet, and whatever is
// fastened to the edge, stay where they belong. It sets out when the browser
// has its pictures and not before, for whatever measures itself as its page
// opens to have done so by then.
//
// A frame that is replaced on the way - an outline, by what it stood for - hands
// the rest of it to the next. Contents that were not there before, or are not
// there after, are no way of the edge: they cross over with the page.

/** as the rail beside it folds (@qualy/layout-default) */
const MOVE = { duration: 220, easing: 'cubic-bezier(0.3, 0.8, 0.2, 1)' } as const

interface Way {
  /** where the page before had it */
  readonly from: number
  /** the frame that has it now */
  readonly frame: HTMLElement
  /** what everything on the way goes by, once it has set out */
  readonly clock?: Animation
}

/** where the edge of the frame was that has just been taken away */
let left: number | undefined
let way: Way | undefined

const partOf = (frame: HTMLElement, part: 'contents' | 'sheet') =>
  frame.querySelector<HTMLElement>(`:scope > [data-slot="folio-${part}"]`)

/** none for contents that are folded away, or that lie over the sheet */
const edgeOf = (frame: HTMLElement): number => partOf(frame, 'sheet')?.offsetLeft ?? 0

/** the two parts, laid out with the edge at one place and drawn as if it were at another */
const drawnAt = (edge: number, laidAt: number, room: number) => ({
  contents: `scaleX(${String(edge / laidAt)})`,
  sheet: `translateX(${String(edge - laidAt)}px) scaleX(${String((room - edge) / (room - laidAt))})`,
})

const go = (
  what: Element,
  [from, to]: readonly [string, string],
  clock?: Animation,
  more?: KeyframeAnimationOptions,
): Animation => {
  const moves = what.animate(
    [from, to].map((transform) => ({ transform, transformOrigin: '0 0' })),
    { ...MOVE, ...more },
  )
  clock?.ready.then(
    () => {
      moves.startTime = clock.startTime
    },
    () => undefined,
  )
  return moves
}

/** the page that came, from where the edge was to where it has it */
const bring = ({ from, frame }: Way, clock: Animation): void => {
  const start = drawnAt(from, edgeOf(frame), frame.clientWidth)
  for (const part of ['contents', 'sheet'] as const) {
    const own = partOf(frame, part)
    if (own !== null) go(own, [start[part], 'none'], clock)
  }
}

/** for the frame that contents and a sheet stand in, side by side */
export function usePageEdge(frame: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const here = frame.current
    if (here === null) return
    if (way !== undefined && way.clock?.playState !== 'finished') {
      way = { ...way, frame: here }
      if (way.clock !== undefined && edgeOf(here) > 0) bring(way, way.clock)
    } else if (left !== undefined) way = { from: left, frame: here }
    left = undefined
    return () => {
      left = edgeOf(here)
    }
  }, [frame])
}

/** for whoever puts one page in the place of another */
export function usePageEdges(): void {
  useLayoutEffect(() => {
    // it is there: whatever edge the one before had is asked for no more
    left = undefined
    return () => {
      // its frame, where it has one still, says where its edge is after this
      left = undefined
      way = undefined
    }
  }, [])
}

/** the pictures of the page before are taken: both set out together */
export const movePageEdge = (): void => {
  if (way === undefined) return
  const { from, frame } = way
  const to = edgeOf(frame)
  if (
    from === to ||
    from === 0 ||
    to === 0 ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    way = undefined
    return
  }
  const end = drawnAt(to, from, frame.clientWidth)
  // Not held at its end, by when nothing is seen of them any more: what is held
  // belongs to the document, and would be there for the next pictures as well.
  const along = (part: 'contents' | 'sheet', clock?: Animation) =>
    go(document.documentElement, ['none', end[part]], clock, {
      pseudoElement: `::view-transition-old(qualy-${part})`,
    })
  const clock = along('sheet')
  along('contents', clock)
  way = { from, frame, clock }
  bring(way, clock)
}
