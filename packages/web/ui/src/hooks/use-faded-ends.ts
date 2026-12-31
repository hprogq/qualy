import { type RefObject, useLayoutEffect, useRef } from 'react'

// What scrolls without a bar says by its ends that it does: it fades out at the
// end there is more of it at, at both while it is somewhere between them, and at
// neither where all of it is there. The fade grows with what has gone out of
// sight, so that nothing comes over the first line at the first touch.
//
// A browser can tie this to the scrolling by itself, and keeps the fade once
// there is nothing left to scroll: what was unfolded, or given a taller window,
// stood there with its first line gone.

/** how deep it gets, which is most of an entry; whatever is brought into sight stands clear of it */
const FADED = 44

const watch = (room: HTMLElement): (() => void) => {
  let worn = ''
  const read = () => {
    // of a room that is hardly there something is left to be read in the middle
    const most = Math.min(FADED, room.clientHeight / 3)
    const deep = (gone: number) => (gone < 1 ? 0 : Math.round(Math.min(most, gone)))
    const above = deep(room.scrollTop)
    const below = deep(room.scrollHeight - room.clientHeight - room.scrollTop)
    const mask =
      above + below === 0
        ? 'none'
        : `linear-gradient(to bottom, transparent, #000 ${String(above)}px, #000 calc(100% - ${String(below)}px), transparent)`
    if (mask === worn) return
    worn = mask
    room.style.maskImage = mask
  }
  // The room may change, and so may what stands in it. It is first asked once
  // it has been laid out anyway, and still before it is seen.
  const sizes = new ResizeObserver(read)
  const take = () => {
    sizes.disconnect()
    sizes.observe(room)
    for (const part of room.children) sizes.observe(part)
  }
  const comes = new MutationObserver(take)
  comes.observe(room, { childList: true })
  take()
  room.style.scrollPaddingBlock = `${String(FADED)}px`
  room.addEventListener('scroll', read, { passive: true })
  return () => {
    sizes.disconnect()
    comes.disconnect()
    room.removeEventListener('scroll', read)
  }
}

/** scrolls no farther than it takes for one of its lines to stand clear of both ends */
export const bringClear = (
  room: HTMLElement,
  line: Element,
  behavior: ScrollBehavior = 'instant',
): void => {
  const [within, at] = [room.getBoundingClientRect(), line.getBoundingClientRect()]
  const [first, last] = [within.top + FADED, within.bottom - FADED]
  const by = at.top < first ? at.top - first : at.bottom > last ? at.bottom - last : 0
  if (by !== 0) room.scrollBy({ top: by, behavior })
}

/** for a list that scrolls down in a room of its own; `off` where it does not */
export const useFadedEnds = (list: RefObject<HTMLElement | null>, off = false): void => {
  const watched = useRef<{ readonly room: HTMLElement; readonly leave: () => void } | null>(null)
  // after every render: the list may come later than what draws it
  useLayoutEffect(() => {
    const room = off ? null : list.current
    if (room === (watched.current?.room ?? null)) return
    watched.current?.leave()
    watched.current = room === null ? null : { room, leave: watch(room) }
  })
  useLayoutEffect(
    () => () => {
      watched.current?.leave()
      watched.current = null
    },
    [],
  )
}
