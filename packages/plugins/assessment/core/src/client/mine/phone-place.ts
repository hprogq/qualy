import { useLayoutEffect, useRef } from 'react'

// On a phone a question is a page over the list it was opened from. Into it,
// the reader starts at its name; back out, they are where they were, on the
// line they pressed.

const scrollerOf = (node: HTMLElement): HTMLElement => {
  for (let at = node.parentElement; at !== null; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if (overflowY === 'auto' || overflowY === 'scroll') return at
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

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
    const scroller = scrollerOf(node)
    if (item !== null) {
      scroller.scrollTop = 0
      node.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
      return
    }
    const line = node.querySelector<HTMLElement>(`[data-line="${CSS.escape(from ?? '')}"]`)
    scroller.scrollTop = left.current?.line === from ? left.current.top : 0
    left.current = null
    if (line === null) return
    line.focus({ preventScroll: true })
    // opened by a link it was never pressed, and may be far down
    const seen = line.getBoundingClientRect()
    if (seen.top < 0 || seen.bottom > window.innerHeight) line.scrollIntoView({ block: 'center' })
  }, [item])
  return {
    room,
    /** the list is about to give way to this question */
    leave: (line: string) => {
      if (room.current !== null) left.current = { top: scrollerOf(room.current).scrollTop, line }
    },
  }
}
