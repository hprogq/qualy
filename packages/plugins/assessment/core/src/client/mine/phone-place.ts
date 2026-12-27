import { useLayoutEffect, useRef } from 'react'

// On a phone a question is a page over the list it was opened from. Into it,
// the reader starts at its name; back out, they are where they were, on the
// line they pressed.

/** the sheet that is there scrolls, and goes with what is on it */
const scrollerOf = (room: HTMLElement | null) =>
  room?.querySelector<HTMLElement>('[data-slot="folio-scroll"]') ?? null

export const usePhonePlace = (item: string | null) => {
  /** what holds the list and the question in turn, and stays while they change */
  const room = useRef<HTMLDivElement | null>(null)
  const was = useRef(item)
  const left = useRef<{ readonly top: number; readonly line: string } | null>(null)
  useLayoutEffect(() => {
    const from = was.current
    was.current = item
    const node = room.current
    if (node === null || from === item) return
    if (item !== null) {
      node.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
      return
    }
    const scroller = scrollerOf(node)
    const line = node.querySelector<HTMLElement>(`[data-line="${CSS.escape(from ?? '')}"]`)
    if (scroller !== null && left.current?.line === from) scroller.scrollTop = left.current.top
    left.current = null
    if (line === null || scroller === null) return
    line.focus({ preventScroll: true })
    // opened by a link it was never pressed, and may be far down
    const [seen, port] = [line.getBoundingClientRect(), scroller.getBoundingClientRect()]
    if (seen.top < port.top || seen.bottom > port.bottom) line.scrollIntoView({ block: 'center' })
  }, [item])
  return {
    room,
    /** the list is about to give way to this question */
    leave: (line: string) => {
      left.current = { top: scrollerOf(room.current)?.scrollTop ?? 0, line }
    },
  }
}
