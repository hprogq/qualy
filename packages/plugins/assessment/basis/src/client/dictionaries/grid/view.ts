import type { Column } from '../../../dictionaries/columns.ts'
import { fit } from '../../../dictionaries/columns.ts'
import { changeOf, type Findings, oddIn } from '../sheet/findings.ts'
import { type Row, type Sheet } from '../sheet/state.ts'
import { BAND, ROW } from './measures.ts'

// Which rows of a list are in sight, in which order and under what: all of
// them as they stand, or those somebody asked for.

export type Filter = 'blank' | 'repeated' | 'changed' | 'odd'

export interface View {
  readonly search: string
  readonly filter: Filter | null
  /** of one column alone, where that was asked for */
  readonly column: string | null
  readonly sort: { readonly column: string; readonly down: boolean } | null
}

export const WHOLE: View = { search: '', filter: null, column: null, sort: null }

export const isWhole = ({ search, filter, sort }: View): boolean =>
  search.trim() === '' && filter === null && sort === null

export type Line =
  | { readonly row: Row; readonly number: number }
  | { readonly band: string; readonly many: number; readonly same: boolean; readonly key: string }

const plain = (text: string) => text.normalize('NFKC').toLowerCase()

/** whether a row has some words in it, as they were written or as its columns read them */
const having = (columns: readonly Column[], words: string) => {
  const sought = plain(words.trim())
  return ({ cells }: Row): boolean =>
    columns.some(({ key, kind }) => {
      const cell = cells[key] ?? ''
      if (cell === '') return false
      return (
        plain(cell).includes(sought) ||
        (kind !== 'text' && kind !== 'choice' && plain(fit(kind, cell).value).includes(sought))
      )
    })
}

const inOrder = (column: Column, down: boolean, locale: string) => {
  const words = new Intl.Collator(locale, { numeric: true })
  const said = ({ cells }: Row) => fit(column.kind, cells[column.key] ?? '').value
  // what is one of a few stands in the order somebody put those in
  const options = new Map((column.options ?? []).map((option, at) => [option, at]))
  const apart = (a: string, b: string): number => {
    if (column.kind === 'choice') {
      const [one, other] = [options.get(a), options.get(b)]
      if (one !== undefined && other !== undefined) return one - other
      if (one !== undefined || other !== undefined) return one === undefined ? 1 : -1
    }
    if (column.kind === 'number' && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b))) {
      return Number(a) - Number(b)
    }
    return words.compare(a, b)
  }
  return (one: Row, other: Row) => {
    const [a, b] = [said(one), said(other)]
    // what says nothing comes last, whichever way the others go
    if (a === '' || b === '') return a === b ? 0 : a === '' ? 1 : -1
    return down ? -apart(a, b) : apart(a, b)
  }
}

/**
 * The keys of the rows a view has, in its order, as the list was when it was
 * asked for: a row somebody puts right stays where it is under their hand,
 * though it is not one that was looked for any more. Null for all as they are.
 */
export const keysIn = (
  { columns, rows }: Sheet,
  { search, filter, column, sort }: View,
  { wanting }: Pick<Findings, 'wanting'>,
  /** whose alphabet words are put in order by */
  locale: string,
): readonly string[] | null => {
  const sorted = columns.find(({ key }) => key === sort?.column)
  if ((filter === null || filter === 'repeated') && search.trim() === '' && sorted === undefined) {
    return null
  }
  const asked = [
    ...(search.trim() === '' ? [] : [having(columns, search)]),
    ...(filter === 'blank'
      ? [
          (row: Row) =>
            (column === null ? [...wanting] : [column]).some(
              (key) => (row.cells[key] ?? '') === '',
            ) && columns.some(({ key }) => (row.cells[key] ?? '') !== ''),
        ]
      : []),
    ...(filter === 'changed' ? [(row: Row) => changeOf(columns, row) !== null] : []),
    ...(filter === 'odd' ? [(row: Row) => oddIn(columns, row).size > 0] : []),
  ]
  const found = rows.filter((row) => asked.every((is) => is(row)))
  return (sorted === undefined ? found : found.toSorted(inOrder(sorted, sort!.down, locale))).map(
    ({ key }) => key,
  )
}

/** whether the rows of one key say the same in everything else */
const alike = (columns: readonly Column[], [first, ...others]: readonly Row[]): boolean =>
  others.every(({ cells }) =>
    columns.every(({ key, prime }) => prime || (cells[key] ?? '') === (first?.cells[key] ?? '')),
  )

export const linesOf = (
  { columns, rows }: Sheet,
  keys: readonly string[] | null,
  repeated: readonly (readonly Row[])[] | null,
  nameOf: (row: Row) => string,
): readonly Line[] => {
  const all = rows.map((row, at): Line => ({ row, number: at + 1 }))
  if (keys === null && repeated === null) return all
  const byKey = new Map(rows.map(({ key }, at) => [key, all[at]!]))
  const lineOf = (key: string) => {
    const line = byKey.get(key)
    return line === undefined ? [] : [line]
  }
  if (repeated === null) return keys!.flatMap(lineOf)
  const wanted = keys === null ? null : new Set(keys)
  return repeated.flatMap((group): readonly Line[] => {
    if (wanted !== null && !group.some(({ key }) => wanted.has(key))) return []
    return [
      {
        band: nameOf(group[0]!),
        many: group.length,
        same: alike(columns, group),
        key: `band ${group[0]!.key}`,
      },
      ...group.flatMap(({ key }) => lineOf(key)),
    ]
  })
}

export interface Heights {
  readonly whole: number
  readonly topOf: (at: number) => number
  /** which line is at a height, held between the first and the last */
  readonly at: (top: number) => number
}

/** where each line of a view stands: told at once where all are as tall, and looked up where they are not */
export const heightsOf = (lines: readonly Line[]): Heights => {
  const last = Math.max(0, lines.length - 1)
  if (!lines.some((line) => 'band' in line)) {
    return {
      whole: lines.length * ROW,
      topOf: (at) => at * ROW,
      at: (top) => Math.min(last, Math.max(0, Math.floor(top / ROW))),
    }
  }
  const tops = [0]
  for (const line of lines) tops.push(tops.at(-1)! + ('band' in line ? BAND : ROW))
  return {
    whole: tops.at(-1)!,
    topOf: (at) => tops[at] ?? tops.at(-1)!,
    at: (top) => {
      let [low, high] = [0, last]
      while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        if (tops[middle]! <= top) low = middle
        else high = middle - 1
      }
      return low
    },
  }
}
