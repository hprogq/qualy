import type { Opened } from '@qualy/plugin-documents/document'
import { COLUMNS_MOST, grouped, HEAD_WITHIN, ROWS_MOST } from './columns.ts'

// The tables in a file somebody brings, whatever kind of file it is: the
// sheets of a workbook, rows with the same separator all the way down, or
// what stands in the cells of a page.

export interface FoundTable {
  /** what it is called: its sheet, or what stands over it; empty where nothing does */
  readonly name: string
  /** every row as wide as the widest */
  readonly rows: readonly (readonly string[])[]
  /** the first and the last page it stands on, from 1, where the file has pages */
  readonly pages?: readonly [from: number, to: number]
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

type Pages = Extract<Opened, { readonly _tag: 'pages' }>['pages']

/** how a page is counted, without its figures and whatever is put around them */
const COUNTED = new Set([
  '#',
  '##',
  '第#页',
  '第#页共#页',
  '共#页第#页',
  '#页',
  'page#',
  'page#of#',
  '#of#',
  'p#',
  'seite#',
  'seite#von#',
])
/** so many lines at the top and at the foot of a page may be about the page and not on it */
const EDGE = 2

/** a line as it is the same on every page, whatever number is in it */
const evenly = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .replace(/\d+/gu, '#')

/** whether some words are what a page is counted with, and not a figure of its own */
export const countsPage = (text: string): boolean =>
  /[^\d\s]/u.test(text) && COUNTED.has(evenly(text))

/**
 * The lines that are about a page and not on it: its number, and what is
 * printed at the top or the foot of every page. The first time such a line
 * comes it may be the title of the whole, and stands.
 */
const asideOf = (pages: Pages) => {
  const met = new Map<string, number>()
  const edges = pages.map(({ lines }) =>
    lines.flatMap(({ text, cells }, at) =>
      cells === undefined && (at < EDGE || at >= lines.length - EDGE)
        ? [{ at, line: evenly(text) }]
        : [],
    ),
  )
  for (const lines of edges)
    for (const line of new Set(lines.map((one) => one.line)))
      met.set(line, (met.get(line) ?? 0) + 1)
  const seen = new Set<string>()
  return edges.map(
    (lines) =>
      new Set(
        lines.flatMap(({ at, line }) => {
          if (COUNTED.has(line) || line === '') return [at]
          if ((met.get(line) ?? 0) < 2) return []
          const again = seen.has(line)
          seen.add(line)
          return again ? [at] : []
        }),
      ),
  )
}

/**
 * Every table of a file with more than one row, in its order. A file that has
 * none and is lines from beginning to end is a list all the same, of one
 * column: names under each other are how many a list is kept.
 */
export const tablesIn = (opened: Opened): readonly FoundTable[] | TablesRefused => {
  const tables: FoundTable[] = []
  const add = (
    name: string,
    rows: readonly (readonly string[])[],
    pages?: readonly [number, number],
  ) => {
    const own = filled(rows)
    if (own.length > 1) {
      tables.push({ name: letters(name), rows: own, ...(pages === undefined ? {} : { pages }) })
    }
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
      const aside = asideOf(opened.pages)
      let over = ''
      let open: string[][] = []
      let from = 0
      let to = 0
      const close = () => {
        if (open.length > 0) add(over, open, [from, to])
        open = []
        over = ''
      }
      opened.pages.forEach(({ number, lines }, n) => {
        lines.forEach(({ text, cells }, at) => {
          // a list goes on over the number of its page and what is printed on every one of them
          if (aside[n]!.has(at)) return
          if (cells === undefined) {
            if (open.length > 0) close()
            over = text
            return
          }
          // what is as wide on the next page is the same table, and what is not is another
          if (open.length > 0 && number !== to && cells.length !== open.at(-1)!.length) close()
          if (open.length === 0) from = number
          to = number
          // the head of a table is printed again on every page it runs over
          if (open[0]?.join('|') !== cells.join('|')) open.push([...cells])
        })
      })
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
 * it say. A list of one column has nothing to tell it by.
 */
export const headOf = (rows: readonly (readonly string[])[]): number | null => {
  const first = rows.slice(0, HEAD_WITHIN)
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
