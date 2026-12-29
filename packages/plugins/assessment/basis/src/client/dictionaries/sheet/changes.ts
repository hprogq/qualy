import type { Cells, Column } from '../../../dictionaries/columns.ts'
import { type Row, says, type Sheet } from './state.ts'

// What of a list on somebody's page has not been saved: the difference
// between it and what the server has, worked out when it is asked for and
// sent in as many parts as it takes.

/** what the server has, a row by its key */
export interface Kept {
  readonly columns: readonly Column[]
  readonly rows: ReadonlyMap<string, Row>
}

export const keptOf = ({ columns, rows }: Pick<Sheet, 'columns' | 'rows'>): Kept => ({
  columns,
  rows: new Map(rows.map((row) => [row.key, row])),
})

export interface Changes {
  /** missing where none was touched */
  readonly columns?: readonly Column[]
  readonly rows: readonly Row[]
  readonly removed: readonly string[]
}

const sameColumn = (one: Column, other: Column | undefined): boolean =>
  one === other ||
  (other !== undefined &&
    one.key === other.key &&
    one.name === other.name &&
    one.kind === other.kind &&
    one.prime === other.prime &&
    (one.options ?? []).join('\n') === (other.options ?? []).join('\n'))

const sameColumns = (one: readonly Column[], other: readonly Column[]): boolean =>
  one === other ||
  (one.length === other.length && one.every((column, at) => sameColumn(column, other[at])))

const sameCells = (
  columns: readonly Column[],
  one: Cells | undefined,
  other: Cells | undefined,
): boolean =>
  one === other || columns.every(({ key }) => (one?.[key] ?? '') === (other?.[key] ?? ''))

/** the cells of the columns there are, which is all that is sent of a row and all that is kept */
const known = (columns: readonly Column[], cells: Cells): Cells =>
  Object.fromEntries(
    columns.flatMap(({ key }) => {
      const cell = cells[key] ?? ''
      return cell === '' ? [] : [[key, cell] as const]
    }),
  )

export const changesOf = (kept: Kept, { columns, rows }: Sheet): Changes => {
  const changed: Row[] = []
  const removed: string[] = []
  let met = 0
  for (const row of rows) {
    const before = kept.rows.get(row.key)
    if (before !== undefined) met += 1
    if (before === row) continue
    if (!says(columns, row)) {
      // a row with nothing in it was never one, or is not one any more
      if (before !== undefined && Object.keys(before.cells).length > 0) removed.push(row.key)
      continue
    }
    const same =
      before !== undefined &&
      before.position === row.position &&
      sameCells(columns, before.cells, row.cells) &&
      sameCells(columns, before.offered, row.offered)
    if (!same) changed.push(row)
  }
  if (met < kept.rows.size) {
    const there = new Set(rows.map(({ key }) => key))
    for (const [key, { cells }] of kept.rows) {
      if (!there.has(key) && Object.keys(cells).length > 0) removed.push(key)
    }
  }
  return {
    ...(sameColumns(columns, kept.columns) ? {} : { columns }),
    rows: changed,
    removed,
  }
}

export const nothingIn = ({ columns, rows, removed }: Changes): boolean =>
  columns === undefined && rows.length === 0 && removed.length === 0

/** what is sent at once: a server reads no more of one request than two megabytes */
const ROWS_AT_ONCE = 1_000
const LETTERS_AT_ONCE = 400_000

/** what goes in one request each, in their order; the first has everything that is about no row */
export const partsOf = (columns: readonly Column[], changes: Changes): readonly Changes[] => {
  // what goes with the first of them takes its room there as well
  const beside = changes.removed.length * 14 + (changes.columns ?? []).length * 400
  const parts: { rows: Row[]; letters: number }[] = [{ rows: [], letters: beside }]
  for (const row of changes.rows) {
    const { offered, ...plain } = row
    const own: Row = {
      ...plain,
      cells: known(columns, row.cells),
      ...(offered === undefined ? {} : { offered: known(columns, offered) }),
    }
    const letters = Object.values({ ...own.cells }).reduce(
      (sum, cell) => sum + cell.length + 14,
      60,
    )
    let part = parts.at(-1)!
    if (part.rows.length >= ROWS_AT_ONCE || part.letters + letters > LETTERS_AT_ONCE) {
      part = { rows: [], letters: 0 }
      parts.push(part)
    }
    part.rows.push(own)
    part.letters += letters
  }
  return parts.map(({ rows }, at) =>
    at === 0
      ? {
          ...(changes.columns === undefined ? {} : { columns: changes.columns }),
          removed: changes.removed,
          rows,
        }
      : { removed: [], rows },
  )
}

/** what the server has once a part is through */
export const keptWith = (kept: Kept, { columns, rows, removed }: Changes): Kept => {
  const after = new Map(kept.rows)
  for (const key of removed) after.delete(key)
  for (const row of rows) after.set(row.key, row)
  return { columns: columns ?? kept.columns, rows: after }
}
