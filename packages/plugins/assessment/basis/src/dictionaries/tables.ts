import type { Opened } from '@qualy/plugin-documents/document'
import { type Column, COLUMNS_MOST, grouped, HEAD_WITHIN, ROWS_MOST } from './columns.ts'
import { alike } from './matching.ts'

// The tables in a file somebody brings, whatever kind of file it is: the
// sheets of a workbook, rows with the same separator all the way down, or
// what stands in the cells of a page.

export interface FoundTable {
  /** what it is called: its sheet, or what stands over it; empty where nothing does */
  readonly name: string
  /** every row as wide as the widest */
  readonly rows: readonly (readonly string[])[]
}

export type TablesRefused = 'locked' | 'kind' | 'broken' | 'too-long' | 'no-table'

const even = (rows: readonly (readonly string[])[]): readonly (readonly string[])[] => {
  const wide = Math.max(0, ...rows.map((row) => row.length))
  return rows.map((row) => [...row, ...Array<string>(wide - row.length).fill('')])
}

/** without what no database keeps: a letter that is none, and half of one */
const letters = (text: string) =>
  text
    .replaceAll('\u0000', '')
    .replace(/\p{Cs}/gu, '')
    .trim()

/** without the rows and columns that have nothing in them */
export const filled = (rows: readonly (readonly string[])[]): readonly (readonly string[])[] => {
  const said = even(rows)
    .map((row) => row.map(letters))
    .filter((row) => row.some((cell) => cell !== ''))
  const wide = said[0]?.length ?? 0
  const columns = Array.from({ length: wide }, (_, n) => n).filter((n) =>
    said.some((row) => row[n] !== ''),
  )
  return said.map((row) => columns.map((n) => row[n]!))
}

/**
 * Every table of a file with more than one row, in its order. A file that has
 * none and is lines from beginning to end is a list all the same, of one
 * column: names under each other are how many a list is kept.
 */
export const tablesIn = (opened: Opened): readonly FoundTable[] | TablesRefused => {
  const tables: FoundTable[] = []
  const add = (name: string, rows: readonly (readonly string[])[]) => {
    const own = filled(rows)
    if (own.length > 1) tables.push({ name: letters(name), rows: own })
  }
  switch (opened._tag) {
    case 'locked':
      return 'locked'
    case 'unopened':
      return 'kind'
    case 'tooLong':
      return 'too-long'
    case 'broken':
      return 'broken'
    case 'flow': {
      let over = ''
      for (const { text, rows } of opened.pieces) {
        if (rows === undefined) {
          over = text
          continue
        }
        add(over, rows)
        over = ''
      }
      if (tables.length > 0) break
      const parts = grouped(opened.pieces, ({ part }) => part)
      for (const pieces of parts.values()) {
        const lines = pieces.filter(({ level, text }) => level === undefined && text !== '')
        const name = pieces.find(({ level }) => level !== undefined)?.text ?? ''
        add(
          name,
          lines.map(({ text }) => [text]),
        )
      }
      break
    }
    case 'pages': {
      let over = ''
      let open: string[][] = []
      const close = () => {
        add(over, open)
        open = []
        over = ''
      }
      for (const { lines } of opened.pages) {
        for (const { text, cells } of lines) {
          if (cells === undefined) {
            if (open.length > 0) close()
            over = text
            continue
          }
          // the head of a table is printed again on every page it runs over
          if (open[0]?.join('|') !== cells.join('|')) open.push([...cells])
        }
      }
      close()
      break
    }
  }
  if (tables.length === 0) return 'no-table'
  // what stands over the first row of a list is none of its rows
  return tables.some(
    ({ rows }) => rows.length > ROWS_MOST + HEAD_WITHIN || rows[0]!.length > COLUMNS_MOST,
  )
    ? 'too-long'
    : tables
}

/** as alike as a column's name and what a file calls it have to be */
const SURELY = 0.75

/** as many of the columns as a row has a word for, where it is about the columns at all */
const NAMED = 0.6
/** a cell that says something of the whole list, and names no column: who filled it in, and when */
const SPEAKS = /\p{L}\s*[:：](?!\/\/)\s*\S/u

/**
 * Whether a row stands over the one that names the columns: a title, which is
 * the same all the way across, what is said of the list as a whole, or a
 * heading that several columns next to each other have in common.
 */
const overTheHead = (row: readonly string[], said: readonly string[]): boolean => {
  const apart = row.filter((cell, n) => cell !== '' && cell !== row[n - 1]).length
  const distinct = new Set(said).size
  return (
    distinct < 2 ||
    said.length < row.length * NAMED ||
    said.some((cell) => SPEAKS.test(cell)) ||
    (distinct < said.length && apart === distinct)
  )
}

/**
 * Which row says what the columns are; null where none does.
 *
 * It names every column, no two alike, and says of none what the rows under
 * it say. A row that calls its columns as the dictionary does needs no other
 * sign, and a list of one column has none.
 */
export const headOf = (
  rows: readonly (readonly string[])[],
  known: readonly Pick<Column, 'name'>[] = [],
): number | null => {
  const first = rows.slice(0, HEAD_WITHIN)
  const called = first.findIndex((row) => {
    const said = [...new Set(row.filter((cell) => cell !== ''))]
    if (said.length < Math.min(2, row.length)) return false
    const ours = said.filter((cell) => known.some(({ name }) => alike(cell, name) >= SURELY))
    return ours.length * 2 > said.length
  })
  if (called !== -1) return called
  for (const [at, row] of first.entries()) {
    const said = row.filter((cell) => cell !== '')
    if (overTheHead(row, said)) continue
    const under = rows.slice(at + 1, at + 40)
    const names = new Set(said).size === said.length
    const figures = said.filter((cell) => /^[\d.,%/\-年月日\s]+$/u.test(cell.normalize('NFKC')))
    const again = row.filter(
      (cell, n) => cell !== '' && under.filter((other) => other[n] === cell).length > 0,
    )
    return names && figures.length * 2 < said.length && again.length === 0 ? at : null
  }
  return null
}
