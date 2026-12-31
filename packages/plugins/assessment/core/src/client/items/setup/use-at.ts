import { type MouseEvent, useCallback, useEffect, useState } from 'react'

// Where on the page something was pressed, for what opens there: the settings
// of a row, right under the pointer rather than at some edge of the row.

export interface At {
  readonly x: number
  readonly y: number
  /** what has the focus again once it is shut */
  readonly from: HTMLElement
}

/** from the keyboard there is no pointer: a little into what was pressed, at its foot */
const INTO = 36
const ABOVE = 10

export const pressedAt = (event: MouseEvent<HTMLElement>): At => {
  const from = event.currentTarget
  const box = from.getBoundingClientRect()
  return event.detail === 0
    ? { from, x: box.left + INTO, y: box.bottom - ABOVE }
    : { from, x: event.clientX, y: event.clientY }
}

/** one thing at a time that opens where it was pressed, and goes once the page has gone on under it */
export const useOpened = <Of>() => {
  const [opened, setOpened] = useState<{ readonly of: Of; readonly at: At } | null>(null)
  const shut = useCallback(() => setOpened(null), [])
  const open = opened !== null
  useEffect(() => {
    if (!open) return
    const stood = new Map<EventTarget, number>()
    // what comes into a list right after the press moves it by itself
    const since = performance.now()
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof Element) || target.closest('[role="dialog"]') !== null) return
      const from = stood.get(target)
      if (from === undefined || performance.now() - since < 1100)
        stood.set(target, target.scrollTop)
      else if (Math.abs(target.scrollTop - from) > 4) shut()
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [open, shut])
  return {
    opened,
    shut,
    /** pressed again it goes */
    turn: (event: MouseEvent<HTMLElement>, of: Of, same: (was: Of) => boolean) => {
      const at = pressedAt(event)
      setOpened((was) => (was !== null && same(was.of) ? null : { of, at }))
    },
    openAt: (at: At, of: Of) => setOpened({ of, at }),
  }
}
