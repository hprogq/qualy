import { type Cells, type Column, COLUMNS_MOST, ROWS_MOST } from '../../../dictionaries/columns.ts'
import { listOf, readTable } from '../../../dictionaries/lists.ts'
import { insertRows, newColumnKey, type Row, says, type Sheet, write } from '../sheet/state.ts'

// What may be done to a block of cells. Everything here takes a list and gives
// one, so that one act is one step back however many cells it was.

type Changes = ReadonlyMap<string, Cells>

/** every cell of some rows and columns with one word in it; nothing empties them */
export const filled = (
  sheet: Sheet,
  rows: readonly Row[],
  columns: readonly Column[],
  word: string,
): Sheet => {
  const cells = Object.fromEntries(columns.map(({ key }) => [key, word]))
  return write(sheet, new Map(rows.map(({ key }) => [key, cells])))
}

/** what the first of some rows says, said by the others as well */
export const filledDown = (
  sheet: Sheet,
  [first, ...others]: readonly Row[],
  columns: readonly Column[],
): Sheet => {
  if (first === undefined) return sheet
  const cells = Object.fromEntries(columns.map(({ key }) => [key, first.cells[key] ?? '']))
  return write(sheet, new Map(others.map(({ key }) => [key, cells])))
}

/** what some rows say, said again by others in turn: what drawing on a block by its corner does */
export const drawnOn = (
  from: readonly Row[],
  to: readonly Row[],
  columns: readonly Column[],
  up: boolean,
): Changes => {
  if (from.length === 0) return new Map()
  return new Map(
    to.map(({ key }, at) => {
      // going up, the block ends where the rows over it begin
      const place = up ? (from.length - ((to.length - at) % from.length)) % from.length : at
      const { cells } = from[place % from.length]!
      return [
        key,
        Object.fromEntries(columns.map((column) => [column.key, cells[column.key] ?? ''])),
      ] as const
    }),
  )
}

const quoted = (cell: string) => (/[\t\n"]/u.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)

/** a block as a table is copied everywhere: a tab between two cells, a line to a row */
export const textOf = (rows: readonly Row[], columns: readonly Column[]): string =>
  rows.map(({ cells }) => columns.map(({ key }) => quoted(cells[key] ?? '')).join('\t')).join('\n')

export interface Pasted {
  readonly sheet: Sheet
  /** the rows that were written in, in their order */
  readonly keys: readonly string[]
  readonly columns: readonly string[]
  /** how many rows or columns there was no more room for */
  readonly left: number
}

type Lines = readonly (readonly string[])[]

/** a table pasted into a list with nothing in it is the list, with the names of its columns */
const asWhole = (sheet: Sheet, block: Lines, nameOf: (number: number) => string): Pasted => {
  const { columns, rows } = listOf([readTable({ name: '', rows: block })], '', newColumnKey)
  const named = columns
    .slice(0, COLUMNS_MOST)
    .map((column, at) =>
      column.name === String(at + 1) ? { ...column, name: nameOf(at + 1) } : column,
    )
  const taken = rows.slice(0, ROWS_MOST)
  const { sheet: after, keys } = insertRows({ ...sheet, columns: named, rows: [] }, 0, taken)
  return {
    sheet: after,
    keys,
    columns: named.map(({ key }) => key),
    left: rows.length - taken.length + columns.length - named.length,
  }
}

/**
 * A block pasted from a cell on: over what is there, into the rows as they are
 * in sight, and beyond the last of them into new ones. One word pasted into
 * several cells goes into each of them.
 */
export const pasted = (
  sheet: Sheet,
  input: {
    readonly block: Lines
    /** the rows from the one it is pasted at on, as they are in sight */
    readonly rows: readonly Row[]
    /** the columns that are chosen, the first of which it is pasted at */
    readonly columns: readonly Column[]
    /** how many of those rows are chosen */
    readonly chosen: number
    /** what a column nobody named is called */
    readonly nameOf: (number: number) => string
    /** whether rows may be added after the last: not in a view of only some of them */
    readonly adds: boolean
  },
): Pasted => {
  const block = input.block.filter((line) => line.length > 0)
  const { nameOf, adds, chosen } = input
  const [first] = input.columns
  if (first === undefined || block.length === 0) {
    return { sheet, keys: [], columns: [], left: 0 }
  }
  const wide = Math.max(...block.map((line) => line.length))
  if (wide > 1 && block.length > 1 && sheet.rows.every((row) => !says(sheet.columns, row))) {
    return asWhole(sheet, block, nameOf)
  }
  if (wide === 1 && block.length === 1) {
    const rows = input.rows.slice(0, chosen)
    return {
      sheet: filled(sheet, rows, input.columns, block[0]![0]!.trim()),
      keys: rows.map(({ key }) => key),
      columns: input.columns.map(({ key }) => key),
      left: 0,
    }
  }
  const at = sheet.columns.findIndex(({ key }) => key === first.key)
  const room = Math.min(wide, COLUMNS_MOST - at)
  const more = Math.max(0, at + room - sheet.columns.length)
  const columns: readonly Column[] = [
    ...sheet.columns,
    ...Array.from({ length: more }, (_, n) => ({
      key: newColumnKey(),
      name: nameOf(sheet.columns.length + n + 1),
      kind: 'text' as const,
      prime: false,
    })),
  ]
  const into = columns.slice(at, at + room)
  const cellsOf = (line: readonly string[]): Cells =>
    Object.fromEntries(into.map(({ key }, n) => [key, (line[n] ?? '').trim()]))
  const there = input.rows.slice(0, block.length)
  const over = write(
    more === 0 ? sheet : { ...sheet, columns },
    new Map(there.map(({ key }, n) => [key, cellsOf(block[n]!)])),
  )
  const beyond = adds
    ? block.slice(there.length, there.length + Math.max(0, ROWS_MOST - sheet.rows.length))
    : []
  const added = insertRows(over, over.rows.length, beyond.map(cellsOf))
  return {
    sheet: beyond.length === 0 ? over : added.sheet,
    keys: [...there.map(({ key }) => key), ...(beyond.length === 0 ? [] : added.keys)],
    columns: into.map(({ key }) => key),
    left: block.length - there.length - beyond.length + wide - room,
  }
}
