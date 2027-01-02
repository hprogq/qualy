import { CLOSE } from '../search/grams.ts'

// The columns of a dictionary, and what may stand in one.
//
// A cell is kept as somebody wrote it and read by the kind of its column, so
// a column that becomes another kind loses nothing of what is in it. What
// does not fit is shown as it is and pointed out, and never refused: nobody
// here knows better what belongs in somebody's list.

export const KINDS = ['text', 'number', 'date', 'choice', 'flag'] as const
export type ColumnKind = (typeof KINDS)[number]

export interface Column {
  /** what its cells are kept under; it stays whatever the column is called */
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  /** it is one of those that tell a row from every other */
  readonly prime: boolean
  /** what may be chosen, in a column of that kind */
  readonly options?: readonly string[]
}

/** what a row says, by the keys of the columns; nothing for an empty cell */
export type Cells = Readonly<Record<string, string>>

/** longer than this it is somebody's database, and no list anybody keeps by hand */
export const ROWS_MOST = 20_000
/** the table of a file begins within as many rows, whatever is said over it */
export const HEAD_WITHIN = 10
/** as many columns, as many letters in a cell, and as many choices as anybody looks through */
export const COLUMNS_MOST = 60
export const CELL_MOST = 2_000
export const OPTIONS_MOST = 200

/** what people write into a name or leave out of it as they please */
const MARKS = String.raw`[\s\p{Pd}\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pc}'"·•・、。,.:;!?/\\]`
const BETWEEN_FIGURES = new RegExp(`(?<=\\p{N})${MARKS}+(?=\\p{N})`, 'gu')
const ANY_MARKS = new RegExp(MARKS, 'gu')

/**
 * A name without spaces, marks and capitals, which is how two ways to write
 * one name are the same. What makes two names of one stays in it: 1.1 is not
 * 11, and C++ is not C#.
 */
export const plainName = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .split(BETWEEN_FIGURES)
    .map((part) => part.replace(ANY_MARKS, ''))
    .join('.')

/** the words of something, where a script that writes without room has one to each letter */
export const wordsIn = (text: string): readonly string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(CLOSE, (run) => ` ${[...run].join(' ')} `)
    .match(/\p{N}+|[\p{L}\p{M}]+/gu) ?? []

export interface Fitted {
  /** as the kind writes it: `2027-12-31`, `1200`, `true` */
  readonly value: string
  /** whether it is what the column is for */
  readonly fits: boolean
}

const YES = new Set(['是', '有', '对', '真', '√', '✓', '✔', 'yes', 'y', 'true', 't', '1', 'on'])
const NO = new Set(['否', '无', '非', '假', '×', '✗', '✘', 'no', 'n', 'false', 'f', '0', 'off'])

const numberOf = (said: string): string | null => {
  const plain = said.replace(/(\d)[,\s](?=\d{3}(?!\d))/gu, '$1')
  if (!/^[+-]?\d+(?:\.\d+)?$/u.test(plain)) return null
  const [whole = '', part = ''] = plain.replace(/^\+/u, '').split('.')
  const rest = part.replace(/0+$/u, '')
  const digits = whole.replace(/^(-?)0+(?=\d)/u, '$1')
  return rest === '' ? digits : `${digits}.${rest}`
}

const two = (value: string) => value.padStart(2, '0')

const daysIn = (year: number, month: number) =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : month === 4 || month === 6 || month === 9 || month === 11
      ? 30
      : 31

/** a day however its parts are parted, or a month where no day is named */
const dateOf = (said: string): string | null => {
  const found =
    /^(\d{4})\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2})\s*日?)?\s*月?(?:[T\s]\s*\d{1,2}:\d{2}(?::\d{2})?)?$/u.exec(
      said,
    ) ?? /^(\d{4})(\d{2})(\d{2})$/u.exec(said)
  if (found === null) return null
  const [, year = '', month = '', day] = found
  const [y, m, d] = [Number(year), Number(month), day === undefined ? 1 : Number(day)]
  // the thirtieth of February is no day
  if (m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null
  return [year, two(month), ...(day === undefined ? [] : [two(day)])].join('-')
}

/** what a cell says in a column of a kind */
export const fit = (kind: ColumnKind, raw: string, options: readonly string[] = []): Fitted => {
  const said = raw.trim()
  const plain = said.normalize('NFKC').trim()
  switch (kind) {
    case 'text':
      return { value: said, fits: true }
    case 'choice':
      return { value: said, fits: options.includes(said) }
    case 'number': {
      const value = numberOf(plain)
      return value === null ? { value: said, fits: false } : { value, fits: true }
    }
    case 'date': {
      const value = dateOf(plain)
      return value === null ? { value: said, fits: false } : { value, fits: true }
    }
    case 'flag': {
      const letter = plain.toLowerCase()
      if (YES.has(letter) || YES.has(said)) return { value: 'true', fits: true }
      if (NO.has(letter) || NO.has(said)) return { value: 'false', fits: true }
      return { value: said, fits: false }
    }
  }
}

export interface ReadCells {
  readonly cells: Cells
  /** the columns whose cell is not what the column is for */
  readonly odd: readonly string[]
}

/** a row as its columns read it: nothing of a column that is not among them */
export const readCells = (columns: readonly Column[], cells: Cells): ReadCells => {
  const read: Record<string, string> = {}
  const odd: string[] = []
  for (const { key, kind, options } of columns) {
    const raw = cells[key]?.trim() ?? ''
    if (raw === '') continue
    const { value, fits } = fit(kind, raw, options)
    read[key] = value
    if (!fits) odd.push(key)
  }
  return { cells: read, odd }
}

/** things by what they have in common, in the order either came */
export const grouped = <A, K>(all: Iterable<A>, by: (one: A) => K): Map<K, A[]> => {
  const groups = new Map<K, A[]>()
  for (const one of all) {
    const key = by(one)
    const group = groups.get(key)
    if (group) group.push(one)
    else groups.set(key, [one])
  }
  return groups
}

/** two or more names somebody wrote into one cell */
export const namesIn = (cell: string): readonly string[] => [
  ...new Set(
    cell
      .split(/[、，,；;|\n]|\s+\/\s+/u)
      .map((one) => one.trim())
      .filter((one) => one !== ''),
  ),
]

/** the first letters of the words of a name, in scripts that part them */
export const initialsOf = (name: string): string =>
  (name.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((word) => [...word][0]!)
    .join('')
    .toLowerCase()

/** two letters next to each other: a word, and not somebody's number for a thing */
const WORD = /\p{L}{2}/u

/**
 * The column that says what a row is, where it is to be said in one: the
 * first of the key that has words in it. A key of a name and a number has the
 * name for this, whichever of them stands first.
 */
export const mainColumn = (
  columns: readonly Column[],
  rows: Iterable<Cells> = [],
): Column | undefined => {
  const primes = columns.filter(({ prime }) => prime)
  const some = [...rows].slice(0, 50)
  return (
    primes.find(({ key }) => some.some((cells) => WORD.test(cells[key] ?? ''))) ??
    primes.find(({ kind }) => kind === 'text') ??
    primes[0] ??
    columns[0]
  )
}

/** what a row is called, by what it says itself */
export const nameIn = (columns: readonly Column[], cells: Cells): string =>
  cells[mainColumn(columns, [cells])?.key ?? ''] ?? ''

/** columns as they may stand: somewhere in them it is said which row is which */
export const withKey = <A extends { readonly prime: boolean }>(
  columns: readonly A[],
): readonly A[] =>
  columns.length === 0 || columns.some(({ prime }) => prime)
    ? columns
    : columns.map((column, at) => (at === 0 ? { ...column, prime: true } : column))

/** so few values, each of them so often, are ones to choose from (§32.132 ⑤) */
const CHOICES_MOST = 20
const CHOICE_TIMES = 3
/** and nobody chooses among sentences */
const CHOICE_LONGEST = 20
/** so many of the cells have to agree for it to be what the column is for */
const MOSTLY = 0.9

/** what a column is for, by what stands in it; text wherever there is doubt */
export const kindOf = (
  values: readonly string[],
): { readonly kind: ColumnKind; readonly options?: readonly string[] } => {
  const said = values.map((value) => value.trim()).filter((value) => value !== '')
  if (said.length === 0) return { kind: 'text' }
  const share = (kind: ColumnKind) =>
    said.filter((value) => fit(kind, value).fits).length / said.length
  const distinct = [...new Set(said)]
  // a one and a nought are numbers wherever anything else is one as well
  if (distinct.length <= 2 && share('flag') === 1 && share('number') < 1) return { kind: 'flag' }
  if (share('date') >= MOSTLY) return { kind: 'date' }
  // a number that begins with noughts is somebody's code for something
  const coded = said.some((value) => /^0\d/u.test(value.normalize('NFKC')))
  if (!coded && share('number') >= MOSTLY) return { kind: 'number' }
  const few =
    // where there is only one, there is nothing to choose
    distinct.length > 1 &&
    distinct.length <= CHOICES_MOST &&
    said.length >= distinct.length * CHOICE_TIMES &&
    distinct.every((value) => [...value].length <= CHOICE_LONGEST)
  return few ? { kind: 'choice', options: distinct } : { kind: 'text' }
}

/** what stands in a column, each once and in the order it comes: what may be chosen from then on */
export const valuesOf = (rows: Iterable<Cells>, key: string): readonly string[] => {
  const values = new Set<string>()
  for (const cells of rows) {
    const value = cells[key]?.trim() ?? ''
    if (value !== '') values.add(value)
  }
  return [...values]
}
