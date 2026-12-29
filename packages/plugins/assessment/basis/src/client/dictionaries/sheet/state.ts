import {
  type Cells,
  type Column,
  type ColumnKind,
  OPTIONS_MOST,
  valuesOf,
  withKey,
} from '../../../dictionaries/columns.ts'
import { type SheetRow, withOptions } from '../../../dictionaries/merging.ts'

// A list as somebody has it on their page, and everything that may be done to
// it there. Each act gives a new list and leaves the one before it as it was,
// which is what taking an act back comes to; a row nothing was done to is the
// very same row.

export interface Row extends SheetRow {
  /** what it says in the edition in force; null where it is new, missing where nothing is in force */
  readonly was?: Cells | null
}

export interface Sheet {
  readonly columns: readonly Column[]
  readonly rows: readonly Row[]
  /** the files something on it was taken from since it was saved */
  readonly imports: readonly string[]
}

/** a page reached without a secure connection has no `randomUUID` */
export const newRowKey = (): string => {
  const own = crypto as Partial<Crypto> & Pick<Crypto, 'getRandomValues'>
  if (own.randomUUID !== undefined) return own.randomUUID()
  const bytes = own.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return [8, 4, 4, 4, 12]
    .map((long, at, all) => {
      const from = all.slice(0, at).reduce((sum, one) => sum + one, 0)
      return hex.slice(from, from + long)
    })
    .join('-')
}
export const newColumnKey = () => newRowKey().slice(0, 8)

/** whether a row says anything in the columns there are; one that does not is none */
export const says = (columns: readonly Column[], { cells }: Pick<Row, 'cells'>): boolean =>
  columns.some(({ key }) => (cells[key] ?? '') !== '')

const without = (cells: Cells | undefined, keys: ReadonlySet<string>): Cells | undefined => {
  if (cells === undefined) return undefined
  const left = Object.entries(cells).filter(([key]) => !keys.has(key))
  return left.length === 0 ? undefined : Object.fromEntries(left)
}

const offering = ({ offered: _, ...row }: Row, offered: Cells | undefined): Row =>
  offered === undefined ? row : { ...row, offered }

/** a row with other words in some of its cells; what somebody writes settles what a file offered there */
const rewritten = (row: Row, cells: Cells): Row => {
  const changed = Object.entries(cells).filter(([key, cell]) => (row.cells[key] ?? '') !== cell)
  const settled = Object.keys(cells).some((key) => row.offered?.[key] !== undefined)
  if (changed.length === 0 && !settled) return row
  const next: Record<string, string> = { ...row.cells }
  for (const [key, cell] of changed) {
    if (cell === '') delete next[key]
    else next[key] = cell
  }
  return offering({ ...row, cells: next }, without(row.offered, new Set(Object.keys(cells))))
}

/** cells written, by the keys of their rows; one with nothing in it is emptied */
export const write = (sheet: Sheet, changes: ReadonlyMap<string, Cells>): Sheet => {
  let touched = false
  const rows = sheet.rows.map((row) => {
    const cells = changes.get(row.key)
    if (cells === undefined) return row
    const next = rewritten(row, cells)
    if (next !== row) touched = true
    return next
  })
  if (!touched) return sheet
  return { ...sheet, rows, columns: withOptions(sheet.columns, changes.values()) }
}

/** two rows closer than this have no room for another between them that anybody could rely on */
const ROOM_LEAST = 1e-7

/** where so many rows stand between two others; null where there is no more room for them */
const placesAt = (rows: readonly Row[], at: number, many: number): readonly number[] | null => {
  const before = rows[at - 1]?.position
  const after = rows[at]?.position
  if (after === undefined) return Array.from({ length: many }, (_, n) => (before ?? 0) + n + 1)
  if (before === undefined) return Array.from({ length: many }, (_, n) => after - many + n)
  const step = (after - before) / (many + 1)
  return step < ROOM_LEAST ? null : Array.from({ length: many }, (_, n) => before + step * (n + 1))
}

/** rows put in from a place on; nothing to a cell is an empty one */
export const insertRows = (
  sheet: Sheet,
  at: number,
  lines: readonly Cells[],
): { readonly sheet: Sheet; readonly keys: readonly string[] } => {
  const places = placesAt(sheet.rows, at, lines.length)
  const published = sheet.rows.some(({ was }) => was !== undefined)
  const added = lines.map((cells, n): Row => ({
    key: newRowKey(),
    position: places?.[n] ?? 0,
    cells: Object.fromEntries(Object.entries(cells).filter(([, cell]) => cell !== '')),
    ...(published ? { was: null } : {}),
  }))
  const rows = sheet.rows.toSpliced(at, 0, ...added)
  return {
    keys: added.map(({ key }) => key),
    sheet: {
      ...sheet,
      // where there is no room left between two of them, all of them are counted anew
      rows: places === null ? rows.map((row, n) => ({ ...row, position: n + 1 })) : rows,
      columns: withOptions(sheet.columns, lines),
    },
  }
}

export const removeRows = (sheet: Sheet, keys: ReadonlySet<string>): Sheet => ({
  ...sheet,
  rows: sheet.rows.filter(({ key }) => !keys.has(key)),
})

/** what a file has otherwise is taken, or let go of: for one cell, or wherever there is any */
export const decide = (
  sheet: Sheet,
  which: 'file' | 'own',
  cell?: { readonly row: string; readonly column: string },
): Sheet => {
  const taken: Cells[] = []
  const rows = sheet.rows.map((row) => {
    if (row.offered === undefined || (cell !== undefined && cell.row !== row.key)) return row
    const keys = new Set(
      Object.keys(row.offered).filter((key) => cell === undefined || cell.column === key),
    )
    const left = without(row.offered, keys)
    if (which === 'own') return offering(row, left)
    const more = Object.fromEntries([...keys].map((key) => [key, row.offered![key]!]))
    taken.push(more)
    return offering({ ...row, cells: { ...row.cells, ...more } }, left)
  })
  return { ...sheet, rows, columns: withOptions(sheet.columns, taken) }
}

export const insertColumns = (sheet: Sheet, at: number, columns: readonly Column[]): Sheet => ({
  ...sheet,
  columns: withKey(sheet.columns.toSpliced(at, 0, ...columns)),
})

/** the last column stays: a list of nothing is none */
export const removeColumns = (sheet: Sheet, keys: ReadonlySet<string>): Sheet => {
  const left = sheet.columns.filter(({ key }) => !keys.has(key))
  if (left.length === 0 || left.length === sheet.columns.length) return sheet
  // what stands in them stays in the rows and is not looked at, so that taking it back is all it takes
  const rows = sheet.rows.some(({ offered }) => offered !== undefined)
    ? sheet.rows.map((row) => offering(row, without(row.offered, keys)))
    : sheet.rows
  return { ...sheet, rows, columns: withKey(left) }
}

export const changeColumn = (
  sheet: Sheet,
  key: string,
  change: Partial<Pick<Column, 'name' | 'prime' | 'options'>>,
): Sheet => ({
  ...sheet,
  columns: withKey(
    sheet.columns.map((column) => (column.key === key ? { ...column, ...change } : column)),
  ),
})

/** whether there are few enough different values in a column to choose among them */
export const choosable = ({ rows }: Pick<Sheet, 'rows'>, key: string): boolean =>
  valuesOf(
    rows.map(({ cells }) => cells),
    key,
  ).length <= OPTIONS_MOST

/** some columns become of another kind; one to choose from begins with what stands in it */
export const setKind = (sheet: Sheet, keys: ReadonlySet<string>, kind: ColumnKind): Sheet => ({
  ...sheet,
  columns: sheet.columns.map((column) => {
    if (!keys.has(column.key) || column.kind === kind) return column
    const { options: _, ...plain } = column
    if (kind !== 'choice') return { ...plain, kind }
    const options = valuesOf(
      sheet.rows.map(({ cells }) => cells),
      column.key,
    )
    return options.length > OPTIONS_MOST ? column : { ...plain, kind, options }
  }),
})

export const moveColumn = (sheet: Sheet, from: number, to: number): Sheet => {
  const column = sheet.columns[from]
  if (column === undefined || from === to) return sheet
  return { ...sheet, columns: sheet.columns.toSpliced(from, 1).toSpliced(to, 0, column) }
}

/** as many empty lines as an empty list shows, to be written in from the first on */
export const BLANK = 20

export const blankRows = (many = BLANK): readonly Row[] =>
  Array.from({ length: many }, (_, n) => ({ key: newRowKey(), position: n + 1, cells: {} }))
