import { type RefObject, useLayoutEffect, useState } from 'react'
import type { Heights } from './view.ts'
import { FOOT, HEAD } from './measures.ts'

/** as many lines more on either side as a turn of the wheel brings in */
const OVER = 8
/** as many as are there before anybody knows how tall the page is */
const FIRST = 40

export interface Visible {
  /** the lines that are drawn: those in sight and a few more on either side of them */
  readonly from: number
  readonly to: number
  /** the first and the last that are in sight, where somebody asks for them */
  readonly first: number
  readonly last: number
}

export const useVisible = (
  seat: RefObject<HTMLDivElement | null>,
  many: number,
  heights: Heights,
  {
    exact,
    footed,
  }: {
    /** which are in sight is said to the line, and not only which are drawn */
    readonly exact: boolean
    /** the last of them stand behind the line another row is begun from */
    readonly footed: boolean
  },
): Visible => {
  const [range, setRange] = useState<Visible>({ from: 0, to: FIRST, first: 0, last: 0 })
  useLayoutEffect(() => {
    const node = seat.current
    if (node === null) return
    const look = () => {
      const first = heights.at(node.scrollTop)
      const last = heights.at(node.scrollTop + node.clientHeight - HEAD - (footed ? FOOT : 0) - 1)
      // moved a few at a time, so that not every step of the wheel draws anything
      const [low, high] = [first - OVER, last + OVER + 1]
      const from = Math.max(0, low - (low % 4))
      const to = high + (4 - (high % 4))
      setRange((now) =>
        now.from === from && now.to === to && (!exact || (now.first === first && now.last === last))
          ? now
          : { from, to, first, last },
      )
    }
    look()
    const watch = new ResizeObserver(look)
    watch.observe(node)
    node.addEventListener('scroll', look, { passive: true })
    return () => {
      watch.disconnect()
      node.removeEventListener('scroll', look)
    }
  }, [seat, heights, many, exact, footed])
  return {
    ...range,
    from: Math.min(range.from, Math.max(0, many - 1)),
    to: Math.min(range.to, many),
  }
}

/** brings a line into sight, clear of what stays over and under the lines */
export const showLine = (node: HTMLElement, heights: Heights, at: number, footed: boolean) => {
  const top = heights.topOf(at)
  const bottom = heights.topOf(at + 1)
  const room = node.clientHeight - HEAD - (footed ? FOOT : 0)
  if (top < node.scrollTop) node.scrollTop = top
  else if (bottom > node.scrollTop + room) node.scrollTop = bottom - room
}
