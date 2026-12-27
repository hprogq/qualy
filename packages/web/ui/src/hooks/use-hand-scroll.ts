import { type RefObject, useLayoutEffect, useRef } from 'react'

// Where a page in the hand is read from. Its sheet scrolls as a whole there
// (components/folio/folio.tsx), and is the same one while a list, a question in
// it and another way of reading that take each other's place on it.

/** so many steps back are found again where they were left */
const STEPS = 6

/**
 * Something that is opened is read from its beginning, and what it was opened
 * from is found where it was left. What it hands back is for the sheet to say
 * that it has been scrolled.
 */
export const useSheetPlace = (sheet: RefObject<HTMLElement | null>, open: string): (() => void) => {
  const trail = useRef<{ readonly what: string; top: number }[]>([])
  useLayoutEffect(() => {
    const port = sheet.current
    const steps = trail.current
    const from = steps.at(-1)
    if (port === null || from?.what === open) return
    const back = steps.at(-2)
    if (back?.what === open) {
      steps.pop()
      port.scrollTop = back.top
      return
    }
    if (from !== undefined) port.scrollTop = 0
    const here = { what: open, top: 0 }
    trail.current = [...steps, here].slice(-STEPS)
    if (from !== undefined) return
    // a page that a server drew may have been scrolled before this was there to
    // hear it; asked for now, it would have to be laid out for the answer alone
    const later = requestAnimationFrame(() => {
      here.top = port.scrollTop
    })
    return () => cancelAnimationFrame(later)
  }, [sheet, open])
  return () => {
    const here = trail.current.at(-1)
    if (here !== undefined && sheet.current !== null) here.top = sheet.current.scrollTop
  }
}

/** where a part that stays at the top would be if it did not */
const restsAt = (part: HTMLElement, port: Element): number => {
  const { position } = part.style
  part.style.position = 'static'
  const top = part.getBoundingClientRect().top - port.getBoundingClientRect().top + port.scrollTop
  part.style.position = position
  return top
}

/**
 * Another face of the same thing begins under the tabs that stayed at the top
 * while the last one was read, and not as far down as that was.
 */
export const useFaceFromTop = (tabs: RefObject<HTMLElement | null>, chosen: unknown): void => {
  const was = useRef(chosen)
  useLayoutEffect(() => {
    if (was.current === chosen) return
    was.current = chosen
    const port = tabs.current?.closest('[data-slot="folio-scroll"]')
    if (port == null || port.scrollTop === 0) return
    for (let part = tabs.current; part !== null && part !== port; part = part.parentElement) {
      if (getComputedStyle(part).position !== 'sticky') continue
      port.scrollTop = Math.min(port.scrollTop, restsAt(part, port))
      return
    }
  }, [tabs, chosen])
}
