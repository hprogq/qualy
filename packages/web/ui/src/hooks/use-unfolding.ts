import { useEffect } from 'react'

// Something is unfolded: what stands under it makes room, and what was folded
// away comes in after that. Put away again, the room closes. Otherwise all of
// it is in another place from one frame to the next, and whoever pressed the
// key has to find it again.
//
// There are some forty places in the product where a key unfolds something -
// a tree, a line of a table, a part of a form - and all of them say so by
// `aria-expanded`. So this is one listener for all of them: it looks at how
// things stand when such a key is pressed and at how they stand in the next
// frame, and moves them from the one to the other. What has a way of its own
// has not moved by then, and is left to it; what has to be fetched first comes
// in by its own outline; and what opens over the page moves nothing at all.

const MOVE = {
  duration: 200,
  easing: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
  // on top of wherever it is put by its own styles
  composite: 'add',
} as const
/** those under it make room first */
const COME = { duration: 160, delay: 50, fill: 'backwards', easing: 'ease-out' } as const
/** nobody looks at more of them than this, and they would all be measured */
const MANY = 600

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** the key, and what it is in, up to what scrolls */
const wayUp = (key: Element): readonly Element[] => {
  const way = [key]
  for (let at = key.parentElement; at !== null && at !== document.body; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) break
    way.push(at)
  }
  return way
}

/** what stands after each of them, which is all that has to make room */
const after = (way: readonly Element[]): readonly Element[] =>
  way.flatMap((one) => {
    const all = [...(one.parentElement?.children ?? [])]
    return all.length > MANY ? [] : all.slice(all.indexOf(one) + 1)
  })

const press = ({ target }: Event): void => {
  const key = target instanceof Element ? target.closest('[aria-expanded]') : null
  if (key === null || still()) return
  const way = wayUp(key)
  const stood = new Map(after(way).map((one) => [one, one.getBoundingClientRect()] as const))
  // the page has answered by its next frame, and nobody has seen the answer yet
  requestAnimationFrame(() => {
    if (!key.isConnected) return
    const room = way.at(-1)?.parentElement?.getBoundingClientRect()
    const foot = Math.min(room?.bottom ?? innerHeight, innerHeight)
    const head = Math.max(room?.top ?? 0, 0)
    const seen = ({ top, bottom }: DOMRect) => bottom > head && top < foot
    for (const one of after(way)) {
      const now = one.getBoundingClientRect()
      const was = stood.get(one)
      if (was === undefined) {
        if (seen(now) && one.getAnimations().length === 0)
          one.animate([{ opacity: 0 }, { opacity: 1 }], COME)
        continue
      }
      const by = was.top - now.top
      if (Math.abs(by) >= 1 && (seen(was) || seen(now)))
        one.animate([{ translate: `0 ${String(by)}px` }, { translate: '0 0' }], MOVE)
    }
  })
}

let asked = 0

/** for the root of the page; asked for twice, it still listens once */
export function useUnfolding(): void {
  useEffect(() => {
    if (asked++ === 0) document.addEventListener('click', press, true)
    return () => {
      if (--asked === 0) document.removeEventListener('click', press, true)
    }
  }, [])
}
