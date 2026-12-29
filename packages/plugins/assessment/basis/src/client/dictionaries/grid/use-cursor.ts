import { type RefObject, useMemo, useRef, useState } from 'react'
import type { Row, Sheet } from '../sheet/state.ts'
import { write } from '../sheet/state.ts'
import type { GridActs, Hanging, Seat } from './acts.ts'
import { type Block, blockOf, type Choice, nextLine, one, placesOf, type Spot } from './choice.ts'
import { showLine } from './use-visible.ts'
import type { Heights, Line } from './view.ts'
import { picksOf, type Writing, writtenOf } from './writing.ts'

// Where somebody is in the grid: which cells are chosen, which one is written
// in, and what it takes to get from one to another. The hand, the keys and
// what is pasted all go by it.

export interface GridParts {
  /** what scrolls, the table in it, and the box everything is typed into */
  readonly seat: RefObject<HTMLDivElement | null>
  readonly own: RefObject<HTMLTableElement | null>
  readonly box: RefObject<HTMLTextAreaElement | null>
}

export interface Cursor extends GridParts {
  readonly sheet: Sheet
  readonly lines: readonly Line[]
  readonly heights: Heights
  readonly places: ReadonlyMap<string, number>
  readonly acts: GridActs | undefined
  readonly choice: Choice | null
  /** the choice by its places in sight; null for none */
  readonly block: Block | null
  readonly choose: (next: Choice | null) => void
  readonly rowAt: (line: number) => Row | undefined
  readonly spotAt: (line: number, column: number) => Spot | null
  readonly cellAt: (line: number, column: number) => HTMLElement | null
  readonly seatOf: (element: Element) => Seat | null
  /** brings a cell into sight */
  readonly show: (line: number, column: number) => void
  readonly goTo: (line: number, column: number, more?: boolean) => void
  /** so many cells on from where the hand is, or as far as there are any */
  readonly move: (down: number, across: number, more?: boolean) => void
  /** the hand is at the box, whatever it was at before */
  readonly focus: () => void
  readonly writing: Writing | null
  readonly setWriting: (writing: Writing | null) => void
  readonly begin: (spot: Spot, how: Writing['how'], text: string) => void
  /** goes on with what the chosen cell says */
  readonly open: () => void
  /** what was written goes into its cell, or a word that was picked for it; or nothing is taken over */
  readonly settle: (takes?: boolean, word?: string) => void
  readonly hanging: Hanging | null
  readonly setHanging: (hanging: Hanging | null) => void
  /** asks which of two a cell is to say */
  readonly hangOffer: (line: number, column: number) => void
}

export const useCursor = (
  parts: GridParts,
  input: {
    readonly sheet: Sheet
    readonly lines: readonly Line[]
    readonly heights: Heights
    /** the column that stays while the others go by */
    readonly main: string
    readonly footed: boolean
    readonly choice: Choice | null
    readonly onChoice: (choice: Choice | null) => void
    readonly acts: GridActs | undefined
  },
): Cursor => {
  const { seat, own, box } = parts
  const { sheet, lines, heights, main, footed, choice, onChoice: choose, acts } = input
  const { columns } = sheet
  const places = useMemo(() => placesOf(lines), [lines])
  const block = blockOf(choice, places, lines, columns)
  const [writing, setWriting] = useState<Writing | null>(null)
  const [hanging, setHanging] = useState<Hanging | null>(null)
  // a cell may be left by more than one way at once, and is written once
  const left = useRef(writing)
  left.current = writing

  const rowAt = (line: number) => {
    const found = lines[line]
    return found !== undefined && 'row' in found ? found.row : undefined
  }
  const spotAt = (line: number, column: number) => {
    const [row, at] = [rowAt(line), columns[column]]
    return row === undefined || at === undefined ? null : { row: row.key, column: at.key }
  }
  const cellAt = (line: number, column: number) =>
    own.current?.querySelector<HTMLElement>(
      `tr[data-line="${String(line)}"] > [data-cell="${String(column)}"]`,
    ) ?? null
  const seatOf = (element: Element) => {
    const node = seat.current
    if (node === null) return null
    const [whole, part] = [node.getBoundingClientRect(), element.getBoundingClientRect()]
    return {
      top: part.top - whole.top + node.scrollTop,
      left: part.left - whole.left + node.scrollLeft,
      width: part.width,
      height: part.height,
    }
  }
  const show = (line: number, column: number) => {
    const node = seat.current
    if (node === null) return
    showLine(node, heights, line, footed)
    const head = own.current?.querySelector(`[data-head="${String(column)}"]`)
    if (head === null || head === undefined || columns[column]?.key === main) return
    const [whole, part] = [node.getBoundingClientRect(), head.getBoundingClientRect()]
    const stuck = own.current?.querySelector(`[data-column="${CSS.escape(main)}"]`)
    // what stays at the side takes its room from the others only once they go by under it
    const side =
      node.scrollLeft > 0 ? (stuck?.getBoundingClientRect().right ?? whole.left) : whole.left
    if (part.left < side) node.scrollLeft -= side - part.left
    else if (part.right > whole.right) node.scrollLeft += part.right - whole.right
  }
  const goTo = (line: number, column: number, more = false) => {
    const spot = spotAt(line, column)
    if (spot === null) return
    show(line, column)
    choose(more && choice !== null ? { from: choice.from, to: spot } : one(spot))
  }
  const begin = (spot: Spot, how: Writing['how'], text: string) => {
    if (acts === undefined) return
    const column = columns.find(({ key }) => key === spot.column)
    const picks = column === undefined ? null : picksOf(column, { text, how })
    const at =
      picks === null ? -1 : how === 'opened' ? picks.findIndex(({ value }) => value === text) : 0
    setHanging(null)
    setWriting({ ...spot, how, text, at })
  }
  return {
    ...parts,
    sheet,
    lines,
    heights,
    places,
    acts,
    choice,
    block,
    choose,
    rowAt,
    spotAt,
    cellAt,
    seatOf,
    show,
    goTo,
    move: (down, across, more = false) => {
      if (block === null || choice === null) return
      // the end that moves is the one the hand is at
      const line = more ? (places.get(choice.to.row) ?? block.at.line) : block.at.line
      const at = more ? columns.findIndex(({ key }) => key === choice.to.column) : block.at.column
      const next = down === 0 ? line : (nextLine(lines, line, down) ?? line)
      goTo(next, Math.min(columns.length - 1, Math.max(0, at + across)), more)
    },
    focus: () => box.current?.focus({ preventScroll: true }),
    writing,
    setWriting,
    begin,
    open: () => {
      if (block === null) return
      const { line, column } = block.at
      const [row, spot] = [rowAt(line), spotAt(line, column)]
      if (row === undefined || spot === null) return
      show(line, column)
      begin(spot, 'opened', row.cells[spot.column] ?? '')
    },
    settle: (takes = true, word) => {
      const now = left.current
      if (now === null) return
      left.current = null
      setWriting(null)
      const column = columns.find(({ key }) => key === now.column)
      if (!takes || column === undefined) return
      const text = word ?? writtenOf(column, now)
      acts?.act((before) => write(before, new Map([[now.row, { [now.column]: text }]])))
    },
    hanging,
    setHanging,
    hangOffer: (line, column) => {
      const [cell, row, at] = [cellAt(line, column), rowAt(line), columns[column]]
      const place = cell === null ? null : seatOf(cell)
      if (place !== null && row !== undefined && at !== undefined) {
        setHanging({ about: 'offer', row, column: at.key, seat: place })
      }
    },
  }
}
