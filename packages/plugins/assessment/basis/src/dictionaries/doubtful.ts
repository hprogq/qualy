import type { Cells } from './columns.ts'
import type { MadeList } from './lists.ts'
import type { SourcePage } from './sources.ts'
import { countsPage } from './tables.ts'

// Cells two models read differently, found again in the list the pages came
// to. A line of a table is a row of the list without its number, so its row is
// the next one that says all that the line does.

interface Doubted {
  /** the cells of the line, as the first of them read it */
  readonly cells: readonly string[]
  /** which of those is not sure, and what the second read there */
  readonly at: number
  readonly other: string
}

/** as they are joined in the text of a line */
const JOINT = 1

/** which cell of a line a place in it is in, and the cell as the second read it */
const inCells = ({
  lines,
  doubts = [],
}: SourcePage): readonly (Doubted & { readonly line: number })[] =>
  doubts.flatMap(({ at: line, before, after, readings: [first, second] }) => {
    const { text = '', cells } = lines[line] ?? {}
    const said = cells?.filter((cell) => cell !== '')
    if (cells === undefined || said === undefined) return []
    // the number of the page, which one of them has at the end of the last row
    if (first === '' && after === '' && countsPage(second)) return []
    const found = text.indexOf(before + first + after)
    if (found === -1) return []
    const place = found + before.length
    let from = 0
    for (const cell of said) {
      const to = from + cell.length
      if (place <= to && place + first.length <= to) {
        const here = place - from
        const other = (cell.slice(0, here) + second + cell.slice(here + first.length)).trim()
        return other === cell ? [] : [{ line, cells, at: cells.indexOf(cell), other }]
      }
      from = to + JOINT
    }
    return []
  })

/**
 * What the second reader has otherwise, by the row of the list it is in. A
 * place that is in none of its rows, a title say, is not in the list and
 * leaves nothing to decide about.
 */
export const offeredIn = (
  pages: readonly SourcePage[],
  { columns, rows }: Pick<MadeList, 'columns' | 'rows'>,
): ReadonlyMap<number, Cells> => {
  const offered = new Map<number, Cells>()
  const keys = columns.map(({ key }) => key)
  let from = 0
  /** the row that says all a line does: the next one, or one before where there is none */
  const rowOf = (cells: readonly string[]): number | null => {
    const said = cells.filter((cell) => cell !== '')
    const holds = (row: number) => {
      const values = new Set(keys.map((key) => rows[row]?.[key] ?? ''))
      // the number of a line is in no column of the list
      const missing = said.filter((cell) => !values.has(cell))
      return missing.every((cell) => /^\d{1,6}$/u.test(cell)) && missing.length < said.length
    }
    for (let row = from; row < rows.length; row += 1) if (holds(row)) return row
    for (let row = 0; row < from; row += 1) if (holds(row)) return row
    return null
  }
  for (const page of pages) {
    for (const { cells, at, other } of inCells(page)) {
      const row = rowOf(cells)
      const key = keys.find((one) => row !== null && rows[row]![one] === cells[at])
      if (row === null || key === undefined) continue
      from = row
      offered.set(row, { ...offered.get(row), [key]: other })
    }
    for (const { at, cells: others } of page.moved ?? []) {
      const cells = page.lines[at]?.cells
      const row = cells === undefined ? null : rowOf(cells)
      if (cells === undefined || row === null) continue
      let next = 0
      const elsewhere: [string, string][] = []
      for (const [n, cell] of cells.entries()) {
        const found = keys.findIndex((key, k) => k >= next && (rows[row]![key] ?? '') === cell)
        // an empty cell is the next of its columns, and the number of a line is in none
        if (found === -1 || (cell === '' && found !== next)) continue
        next = found + 1
        if (others[n] !== cell) elsewhere.push([keys[found]!, others[n] ?? ''])
      }
      offered.set(row, { ...Object.fromEntries(elsewhere), ...offered.get(row) })
    }
  }
  return offered
}
