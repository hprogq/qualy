import { useLayoutEffect, useRef, useState } from 'react'
import type { ClaimFilter } from './use-claim-filter.ts'

/**
 * Whether the filters stand in one row with the search and the order, and
 * where the chosen one sits in it.
 *
 * The row needs the filters to fit in it whole. A pane wide enough by its own
 * measure may still not hold them: a language whose words run long, a reader
 * with more filters. Then it takes the narrower toolbar, where the filters
 * wrap, and remembers the width the row needed, so a pane that widens again
 * gets the row back.
 */
export const useToolbarShape = ({
  paneWidth,
  roomy,
  filter: { offered, active },
}: {
  paneWidth: number | null
  roomy: boolean
  filter: ClaimFilter
}) => {
  const chipRow = useRef<HTMLDivElement | null>(null)
  // Where the chosen filter sits in its row, measured, so one face slides
  // between filters rather than one switching off and another on. Measured
  // again whenever the row is laid out anew: a count that gains a digit
  // widens its filter and moves every one after it.
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null)
  const offeredKey = offered.map((one) => `${one.label()}:${String(one.count)}`).join()
  const [rowNeeds, setRowNeeds] = useState<{ key: string; width: number } | null>(null)
  const cramped =
    rowNeeds !== null &&
    rowNeeds.key === offeredKey &&
    paneWidth !== null &&
    paneWidth < rowNeeds.width
  const wide = roomy && !cramped
  useLayoutEffect(() => {
    const row = chipRow.current
    if (!wide || row === null || paneWidth === null) return
    // the search has given up its room first, so what is still over is the
    // filters' own
    const over = row.scrollWidth - row.clientWidth
    if (over > 1) setRowNeeds({ key: offeredKey, width: paneWidth + over })
  }, [wide, offeredKey, paneWidth])

  useLayoutEffect(() => {
    const row = chipRow.current
    if (row === null || !wide) {
      setMark(null)
      return
    }
    const measure = () => {
      const on = row.querySelector(`[data-chip="${active}"]`)
      if (!(on instanceof HTMLElement)) return
      setMark((was) =>
        was !== null && was.left === on.offsetLeft && was.width === on.offsetWidth
          ? was
          : { left: on.offsetLeft, width: on.offsetWidth },
      )
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(row)
    return () => watch.disconnect()
  }, [active, wide, offeredKey])
  return { row: chipRow, wide, mark }
}
