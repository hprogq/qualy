import { type Column, fit } from '../../../dictionaries/columns.ts'
import { keyOf, primesOf } from '../../../dictionaries/keys.ts'
import type { Row, Sheet } from './state.ts'

// What is the matter with a list: cells with nothing in them, cells their
// column is not for, rows its key does not tell apart, and what a file says
// otherwise. All of it is only pointed out; nothing of it stands in the way.

export type Change = 'added' | 'changed'

/** how a row differs from what is in force; null where it does not, or nothing is */
export const changeOf = (columns: readonly Column[], { cells, was }: Row): Change | null => {
  if (was === undefined) return null
  if (was === null) return 'added'
  if (was === cells) return null
  return columns.some(({ key }) => (cells[key] ?? '') !== (was[key] ?? '')) ? 'changed' : null
}

/** what there is to say of a row by itself; it is worked out once for as long as the row is the same */
interface Told {
  readonly columns: readonly Column[]
  /** it has anything in it */
  readonly said: boolean
  /** the columns it has nothing in */
  readonly blank: readonly string[]
  /** the columns whose cell is not what the column is for */
  readonly odd: ReadonlySet<string>
  readonly change: Change | null
  /** what it is told from the others by */
  readonly key: string
}

const known = new WeakMap<Row, Told>()
const NONE: ReadonlySet<string> = new Set()

const toldOf = (columns: readonly Column[], row: Row): Told => {
  const before = known.get(row)
  if (before?.columns === columns) return before
  const odd = new Set<string>()
  const blank: string[] = []
  for (const { key, kind, options } of columns) {
    const cell = row.cells[key] ?? ''
    if (cell === '') blank.push(key)
    else if (kind !== 'text' && !fit(kind, cell, options).fits) odd.add(key)
  }
  const told: Told = {
    columns,
    said: blank.length < columns.length,
    blank,
    odd: odd.size === 0 ? NONE : odd,
    change: changeOf(columns, row),
    key: keyOf(primesOf(columns), row.cells),
  }
  known.set(row, told)
  return told
}

/** more than this to read anew is read a little at a time */
const AT_ONCE = 1_000
/** how long the page is kept from answering for it */
const SLICE_MS = 8

const unread = ({ columns }: Sheet, row: Row) => known.get(row)?.columns !== columns

/** whether so much of a list is still to be read that the page would stand still for it */
export const isLongRead = (sheet: Sheet): boolean => {
  if (sheet.rows.length <= AT_ONCE) return false
  let many = 0
  for (const row of sheet.rows) if (unread(sheet, row) && ++many > AT_ONCE) return true
  return false
}

/** reads every row, and lets the page answer in between; false where it was called off */
export const readThrough = async (sheet: Sheet, signal: AbortSignal): Promise<boolean> => {
  let until = performance.now() + SLICE_MS
  for (const row of sheet.rows) {
    toldOf(sheet.columns, row)
    if (performance.now() < until) continue
    await new Promise((resolve) => setTimeout(resolve))
    if (signal.aborted) return false
    until = performance.now() + SLICE_MS
  }
  return !signal.aborted
}

/** the columns of a row whose cell is not what the column is for */
export const oddIn = (columns: readonly Column[], row: Row): ReadonlySet<string> =>
  toldOf(columns, row).odd

export interface Findings {
  /** rows with anything in them */
  readonly rows: number
  /** how many of those have nothing in a column */
  readonly blanks: ReadonlyMap<string, number>
  /** the columns whose empty cells are pointed out: most of the others say something */
  readonly wanting: ReadonlySet<string>
  /** rows with an empty cell in one of those columns */
  readonly blank: number
  readonly odd: number
  readonly offered: number
  readonly added: number
  readonly changed: number
  /** the rows of each key that is there more than once */
  readonly repeated: readonly (readonly Row[])[]
}

/** as much of a column as may be empty before it is no more than something to add */
const WANTING = 0.5

export const findingsOf = ({ columns, rows }: Sheet): Findings => {
  const blanks = new Map(columns.map(({ key }) => [key, 0]))
  const groups = new Map<string, Row[]>()
  const said: Told[] = []
  let [odd, offered, added, changed] = [0, 0, 0, 0]
  for (const row of rows) {
    const told = toldOf(columns, row)
    if (!told.said) continue
    said.push(told)
    for (const key of told.blank) blanks.set(key, blanks.get(key)! + 1)
    if (told.odd.size > 0) odd += 1
    if (row.offered !== undefined) offered += 1
    if (told.change === 'added') added += 1
    else if (told.change === 'changed') changed += 1
    if (told.key === '') continue
    const group = groups.get(told.key)
    if (group === undefined) groups.set(told.key, [row])
    else group.push(row)
  }
  const wanting = new Set(
    columns.flatMap(({ key, prime }) => {
      const many = blanks.get(key)!
      return many > 0 && (prime || many <= said.length * WANTING) ? [key] : []
    }),
  )
  return {
    rows: said.length,
    blanks,
    wanting,
    blank:
      wanting.size === 0
        ? 0
        : said.reduce(
            (many, told) => many + (told.blank.some((key) => wanting.has(key)) ? 1 : 0),
            0,
          ),
    odd,
    offered,
    added,
    changed,
    repeated: [...groups.values()].filter((group) => group.length > 1),
  }
}
