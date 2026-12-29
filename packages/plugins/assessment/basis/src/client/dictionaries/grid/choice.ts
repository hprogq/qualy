import type { Column } from '../../../dictionaries/columns.ts'
import type { Row } from '../sheet/state.ts'
import type { Line } from './view.ts'

// Which cells of a list are chosen: a block of them, from the one it was begun
// at to the one the hand is at. The two are known by the keys of their row and
// column, so that a row somebody puts in over them moves nothing.

export interface Spot {
  readonly row: string
  readonly column: string
}

export interface Choice {
  readonly from: Spot
  readonly to: Spot
  /** the block is whole rows or whole columns, however many of either there are */
  readonly whole?: 'rows' | 'columns'
}

export const one = (spot: Spot): Choice => ({ from: spot, to: spot })

/** the same block by its places in the view */
export interface Block {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
  /** the cell the hand is at */
  readonly at: { readonly line: number; readonly column: number }
}

/** where the rows of a view stand in it */
export const placesOf = (lines: readonly Line[]): ReadonlyMap<string, number> => {
  const before = placed.get(lines)
  if (before !== undefined) return before
  const places = new Map<string, number>()
  lines.forEach((line, at) => {
    if ('row' in line) places.set(line.row.key, at)
  })
  placed.set(lines, places)
  return places
}
/** asked for by more than one part of the page, and the same for as long as the lines are */
const placed = new WeakMap<readonly Line[], ReadonlyMap<string, number>>()

export const blockOf = (
  choice: Choice | null,
  places: ReadonlyMap<string, number>,
  lines: readonly Line[],
  columns: readonly Column[],
): Block | null => {
  if (choice === null || lines.length === 0) return null
  const columnAt = (key: string) => columns.findIndex((column) => column.key === key)
  const [begun, line] = [places.get(choice.from.row), places.get(choice.to.row)]
  const [across, column] = [columnAt(choice.from.column), columnAt(choice.to.column)]
  if (begun === undefined || line === undefined || across < 0 || column < 0) return null
  const all = columns.length - 1
  const { whole } = choice
  return {
    top: whole === 'columns' ? 0 : Math.min(begun, line),
    bottom: whole === 'columns' ? lines.length - 1 : Math.max(begun, line),
    left: whole === 'rows' ? 0 : Math.min(across, column),
    right: whole === 'rows' ? all : Math.max(across, column),
    at: { line: begun, column: across },
  }
}

/** the rows and columns of a block, without what stands between groups of them */
export const partsOfBlock = (
  { top, bottom, left, right }: Block,
  lines: readonly Line[],
  columns: readonly Column[],
): { readonly rows: readonly Row[]; readonly columns: readonly Column[] } => ({
  rows: lines.slice(top, bottom + 1).flatMap((line) => ('row' in line ? [line.row] : [])),
  columns: columns.slice(left, right + 1),
})

/** the next row from a line on, over whatever stands between; null where there is none */
export const nextLine = (lines: readonly Line[], from: number, step: number): number | null => {
  const way = Math.sign(step)
  let last: number | null = null
  for (let at = from + way, left = Math.abs(step); left > 0; at += way) {
    const line = lines[at]
    if (line === undefined) break
    if (!('row' in line)) continue
    last = at
    left -= 1
  }
  return last
}
