import { type RefObject, useLayoutEffect, useRef } from 'react'

// Something a reader takes along to another page: it stands on the page that is
// left and on the one that comes, in another place and of another size, and goes
// from the one to the other instead of being gone here and new there.
//
// It is the thing on the new page that moves, and no picture of the old one, as
// with the edge of a page (use-page-edge.ts): the page is there with the press,
// whole, and is read and pressed meanwhile. Whoever goes on before it has arrived
// has it go on from where it has got to.

/** as a page comes out of the sheet it was opened on (components/sheaf/opening.tsx) */
const MOVE = { duration: 560, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' } as const

/** where something is in the window, by its middle, and how far across it goes */
interface Spot {
  readonly x: number
  readonly y: number
  readonly across: number
}

/** where the things were that are being taken away, for those put in their place with it */
const left = new Map<string, Spot>()

/** nothing where it is not drawn, or not in the window */
const spotOf = (thing: Element, share: number): Spot | undefined => {
  const { x, y, width, height } = thing.getBoundingClientRect()
  if (width === 0 || height === 0) return undefined
  if (x > window.innerWidth || x + width < 0) return undefined
  if (y > window.innerHeight || y + height < 0) return undefined
  return { x: x + width / 2, y: y + height / 2, across: width * share }
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Has something go to its place from where it stood under the same name on the
 * page before. `share` is how much of its own width the thing takes, where it is
 * drawn with room around it: it is that part of both that is brought together.
 */
export function useCarried(
  name: string,
  thing: RefObject<Element | null>,
  {
    share = 1,
    onCarried,
  }: {
    readonly share?: number
    /** it sets out, and nothing of the page has been painted yet */
    readonly onCarried?: (moves: Animation) => void
  } = {},
): void {
  const told = useRef(onCarried)
  useLayoutEffect(() => {
    const here = thing.current
    if (here === null) return
    const from = left.get(name)
    const to = from === undefined || still() ? undefined : spotOf(here, share)
    let moves: Animation | undefined
    if (from !== undefined && to !== undefined) {
      const [dx, dy, size] = [from.x - to.x, from.y - to.y, from.across / to.across]
      if (Math.hypot(dx, dy) > 1 || Math.abs(size - 1) > 0.01) {
        moves = here.animate(
          [
            {
              transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${size.toFixed(4)})`,
            },
            { transform: 'none' },
          ],
          MOVE,
        )
        told.current?.(moves)
      }
    }
    return () => {
      const spot = spotOf(here, share)
      moves?.cancel()
      if (spot === undefined) return
      left.set(name, spot)
      // what comes later than the page put in place of this one has nothing to do with it
      queueMicrotask(() => left.delete(name))
    }
  }, [name, share, thing])
}
