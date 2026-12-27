import { type RefObject, useLayoutEffect } from 'react'

/** with less room than this it stands for nothing any more */
const LEAST = 96
/** the rows fade out where they are cut, as they do where nobody knows how many there are */
const FADE = 'linear-gradient(to bottom, #000 calc(100% - 88px), transparent)'

/**
 * What only stands for a list is no longer than there is room for on a phone:
 * there is nothing at its end to scroll to, and a scrollbar would be there for
 * as long as the answer takes. Cut only where that is all that makes the page
 * too long, and not under somebody who has scrolled already.
 */
export function useWithin(part: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const node = part.current
    const scroll = node?.closest('[data-slot="folio-scroll"]')
    if (node == null || scroll == null || scroll.scrollTop > 0) return
    const over = scroll.scrollHeight - scroll.clientHeight
    const tall = node.offsetHeight
    if (over <= 0 || tall - over < LEAST) return
    Object.assign(node.style, {
      maxHeight: `${String(tall - over)}px`,
      overflow: 'clip',
      maskImage: FADE,
    })
  }, [part])
}
