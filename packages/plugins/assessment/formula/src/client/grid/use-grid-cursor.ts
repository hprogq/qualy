import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { Move } from './CellEditor.tsx'

// Where in a table somebody writes, and how they get from one cell to the
// next: by a press, by the arrows, by Enter and by Tab. A cell is words until
// the hand is on it; whoever draws the table puts a box over that one cell.

export interface GridPlace {
  readonly row: string
  readonly column: string
  /** it was reached by a press, and not by the keys */
  readonly pressed: boolean
}

export interface GridCursor {
  /** the cell that is written in; null while none is */
  readonly at: GridPlace | null
  readonly goTo: (place: GridPlace | null) => void
  /**
   * Goes on from the cell that is written in; false where there is nowhere to
   * go. `as`: what its row goes by from now on, where the cell names it.
   */
  readonly move: (way: Move, as?: string) => boolean
  /** lets go of one cell, unless the hand is somewhere else by now */
  readonly leave: (row: string, column: string) => void
  /** what the cell held when the hand came to it; null where it holds something else for good */
  readonly began: () => string | null
  /** what is there now stays, and giving up goes no further back */
  readonly keep: () => void
  readonly giveUp: () => void
  /** the cell itself, for something to be said beside it */
  readonly cell: HTMLElement | null
  readonly cellAt: (row: string, column: string) => HTMLElement | null
  readonly seat: React.RefObject<HTMLDivElement | null>
  readonly own: React.RefObject<HTMLTableElement | null>
  readonly onMouseDown: (event: MouseEvent) => void
  /** the table reached by the keyboard is written in from its first cell on */
  readonly onReached: (event: React.FocusEvent) => void
}

export const useGridCursor = ({
  rows,
  columns,
  textOf,
  onAdd,
  stays = [],
}: {
  /** the rows that can be written in, in the order they stand */
  readonly rows: readonly string[]
  readonly columns: readonly string[]
  readonly textOf: (row: string, column: string) => string
  /** begins another row, and says which it is; Enter at the end of the last one asks for it */
  readonly onAdd?: (() => string | undefined) | undefined
  /** the columns that stay in sight while the others go by */
  readonly stays?: readonly string[]
}): GridCursor => {
  const seat = useRef<HTMLDivElement>(null)
  const own = useRef<HTMLTableElement>(null)
  const [held, setHeld] = useState<GridPlace | null>(null)
  const [cell, setCell] = useState<HTMLElement | null>(null)
  const began = useRef<string | null>('')
  const at = held !== null && rows.includes(held.row) && columns.includes(held.column) ? held : null

  const cellAt = (row: string, column: string): HTMLElement | null =>
    own.current?.querySelector<HTMLElement>(
      `[data-row="${CSS.escape(row)}"] > [data-cell="${CSS.escape(column)}"]`,
    ) ?? null

  const goTo = (place: GridPlace | null) => {
    setHeld(place)
    began.current =
      place === null || !rows.includes(place.row) ? '' : textOf(place.row, place.column)
  }

  // the cell that is written in is brought clear of what stays at the edges
  const staying = useMemo(() => new Set(stays), [stays])
  useLayoutEffect(() => {
    const node = at === null ? null : cellAt(at.row, at.column)
    setCell(node)
    const scroller = seat.current
    if (at === null || node === null || scroller === null) return
    const box = node.getBoundingClientRect()
    const room = scroller.getBoundingClientRect()
    if (!staying.has(at.column)) {
      const beside = [...stays].flatMap((column) => {
        const other = cellAt(at.row, column)
        return other === null ? [] : [other.getBoundingClientRect()]
      })
      const from = Math.max(
        room.left,
        ...beside.filter((one) => one.left < room.left + room.width / 2).map(({ right }) => right),
      )
      const until = Math.min(
        room.left + scroller.clientWidth,
        ...beside.filter((one) => one.left >= room.left + room.width / 2).map(({ left }) => left),
      )
      if (box.left < from) scroller.scrollLeft -= from - box.left + 8
      else if (box.right > until) scroller.scrollLeft += box.right - until + 8
    }
    const top = own.current?.tHead?.getBoundingClientRect().bottom ?? room.top
    const foot = own.current?.tFoot?.getBoundingClientRect().top ?? room.bottom
    if (box.top < top) scroller.scrollTop -= top - box.top
    else if (box.bottom > foot) scroller.scrollTop += box.bottom - foot
    // only a cell that is gone to is brought into view, not one that changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at?.row, at?.column])

  const move = (way: Move, as?: string): boolean => {
    if (at === null) return false
    const down = rows.indexOf(at.row)
    const across = columns.indexOf(at.column)
    const to = (row: number, column: number): boolean => {
      const [next, there] = [rows[row], columns[column]]
      if (next === undefined || there === undefined) return false
      goTo({ row: next, column: there, pressed: false })
      if (row === down && as !== undefined) {
        setHeld({ row: as, column: there, pressed: false })
      }
      return true
    }
    switch (way) {
      case 'up':
      case 'enter-back':
        return to(down - 1, across)
      case 'down':
        return to(down + 1, across)
      case 'left':
        return to(down, across - 1)
      case 'right':
        return to(down, across + 1)
      case 'enter': {
        if (to(down + 1, across)) return true
        // at the end of the last line the next one is begun
        const added = across === columns.length - 1 ? onAdd?.() : undefined
        if (added !== undefined) goTo({ row: added, column: columns[0]!, pressed: false })
        return true
      }
      case 'next':
        return to(down, across + 1) || to(down + 1, 0)
      case 'back':
        return to(down, across - 1) || to(down - 1, columns.length - 1)
    }
  }

  return {
    at,
    goTo,
    move,
    leave: (row, column) =>
      setHeld((now) => (now?.row === row && now.column === column ? null : now)),
    began: () => began.current,
    keep: () => {
      began.current = null
    },
    giveUp: () => {
      setHeld(null)
      seat.current?.focus({ preventScroll: true })
    },
    cell,
    cellAt,
    seat,
    own,
    onMouseDown: (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return
      if (event.target.closest('button, input, textarea, a, [role="listbox"]') !== null) return
      const pressed = event.target.closest<HTMLElement>('td[data-cell]')
      const row = pressed?.parentElement?.dataset['row']
      const column = pressed?.dataset['cell']
      if (row === undefined || column === undefined) return
      if (!rows.includes(row) || !columns.includes(column)) return
      // the press is on the cell, and what stands in it is not selected by it
      event.preventDefault()
      goTo({ row, column, pressed: true })
    },
    onReached: (event) => {
      if (event.target !== event.currentTarget || !event.target.matches(':focus-visible')) return
      const [row] = rows
      const [column] = columns
      if (row !== undefined && column !== undefined && at === null) {
        goTo({ row, column, pressed: false })
      }
    },
  }
}
