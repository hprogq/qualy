import { distinctGrams } from '../search/grams.ts'
import {
  type Cells,
  type Column,
  type ColumnKind,
  type ColumnRole,
  fit,
  kindOf,
  namesIn,
  plainName,
} from './columns.ts'
import { shortens } from './finding.ts'

// Which column of a file is which of a dictionary.
//
// Two things say it: what the columns are called, and what stands in them.
// People rename their columns from one year to the next and hand in lists
// that others made, so the same names or the same three levels in a column
// say more than its head does. It is only proposed: whoever brings the file
// sees it column by column and says otherwise where it is wrong.

/** what is to become of a column of a file */
export interface Mapping {
  /** which column of the file, from 0 */
  readonly at: number
  /** the column of the dictionary it goes into; null for one that is new, or left out */
  readonly to: string | null
  /** what a new one is to be; missing for one that is left out */
  readonly as?: {
    readonly name: string
    readonly kind: ColumnKind
    readonly role: ColumnRole | null
    readonly options?: readonly string[] | undefined
  }
}

/** how much two words have in common by their pairs of letters, from 0 to 1 */
export const alike = (one: string, other: string): number => {
  const [a, b] = [plainName(one), plainName(other)]
  if (a === '' || b === '') return 0
  if (a === b) return 1
  const [left, right] = [new Set(distinctGrams(a)), new Set(distinctGrams(b))]
  const both = [...left].filter((gram) => right.has(gram)).length
  const share = (2 * both) / (left.size + right.size)
  // a longer name for the same thing often has the shorter one in it
  const inside = [...a].length >= 2 && [...b].length >= 2 && (a.includes(b) || b.includes(a))
  return inside ? Math.max(share, 0.75) : share
}

/** as many values as say what is in a column */
const SEEN_MOST = 2_000

const valuesOf = (column: Pick<Column, 'kind' | 'role'>, cells: readonly string[]) => {
  const values = new Set<string>()
  for (const cell of cells.slice(0, SEEN_MOST)) {
    if (cell === '') continue
    const parts = column.role === 'other-names' ? namesIn(cell) : [fit(column.kind, cell).value]
    for (const part of parts) values.add(plainName(part) || part)
  }
  return values
}

/** how much of what stands in one column stands in the other as well */
const shared = (one: ReadonlySet<string>, other: ReadonlySet<string>): number => {
  const [few, many] = one.size <= other.size ? [one, other] : [other, one]
  if (few.size === 0) return 0
  return [...few].filter((value) => many.has(value)).length / few.size
}

/** so much has to speak for two columns being one */
const LEAST = 0.5
/** two columns with so few different values may have them in common by chance */
const TELLING = 3

const fitsInto = ({ kind }: Pick<Column, 'kind'>, cells: readonly string[]): number => {
  const said = cells.slice(0, SEEN_MOST).filter((cell) => cell !== '')
  if (said.length === 0 || kind === 'text' || kind === 'choice') return 1
  return said.filter((cell) => fit(kind, cell).fits).length / said.length
}

const columnAt = (rows: readonly (readonly string[])[], at: number) =>
  rows.map((row) => row[at]?.trim() ?? '')

/** the head of a column that has none */
const nameless = (at: number) => String(at + 1)

/** which of a file's columns has the names in it: words, and nearly each of them once */
const namesAt = (
  heads: readonly string[],
  rows: readonly (readonly string[])[],
  free: readonly number[],
): number | undefined =>
  free
    .map((at) => {
      const said = columnAt(rows, at).filter((cell) => cell !== '')
      const words = kindOf(said).kind === 'text' && said.some((cell) => /\p{L}{2}/u.test(cell))
      const own = said.length === 0 ? 0 : new Set(said).size / said.length
      const full = rows.length === 0 ? 0 : said.length / rows.length
      return { at, worth: words ? own * full : 0 }
    })
    // of two that are as good the first is, since that is where people put it
    .toSorted((a, b) => Math.round(b.worth * 10) - Math.round(a.worth * 10) || a.at - b.at)
    .find(({ worth }) => worth > 0)?.at ?? (heads.length > 0 ? free[0] : undefined)

/** whether a column has what else the names beside it are called: most of them shorter, each its own */
const callsThem = (names: readonly string[], cells: readonly string[]): boolean => {
  const pairs = cells
    .slice(0, SEEN_MOST)
    .flatMap((cell, n) => (cell === '' || names[n] === '' ? [] : [[cell, names[n]!] as const]))
  if (pairs.length < TELLING) return false
  const own = new Set(pairs.map(([cell]) => cell)).size
  const short = pairs.filter(([cell, name]) => namesIn(cell).some((one) => shortens(one, name)))
  return own >= pairs.length * 0.8 && short.length >= pairs.length * 0.5
}

/**
 * Mappings as they can be followed: into columns there are, one column into
 * each, and names taken over only by a dictionary that has none yet.
 */
export const followable = (
  mappings: readonly Mapping[],
  columns: readonly Pick<Column, 'key'>[],
  empty: boolean,
): readonly Mapping[] => {
  const open = new Set(columns.map(({ key }) => key))
  let names = empty
  return mappings.map(({ at, to, as }): Mapping => {
    if (to !== null) return { at, to: open.delete(to) ? to : null }
    if (as === undefined) return { at, to }
    if (as.role !== 'name') return { at, to, as }
    const takes = names
    names = false
    return { at, to, as: takes ? as : { ...as, role: null } }
  })
}

/**
 * A proposal for every column of a file. `heads` is what the file calls
 * them, `rows` what stands under it, `known` the rows the dictionary has.
 */
export const matchColumns = (
  columns: readonly Column[],
  known: readonly Cells[],
  heads: readonly string[],
  rows: readonly (readonly string[])[],
): readonly Mapping[] => {
  const ats = heads.map((_, at) => at)
  const cells = ats.map((at) => columnAt(rows, at))
  // what stands in a column reads the same for every column of one kind
  const read = new Map<string, { readonly values: ReadonlySet<string>; readonly fits: number }>()
  const theirsAs = (column: Column, at: number) => {
    const id = `${String(at)} ${column.kind} ${column.role ?? ''}`
    const known_ = read.get(id)
    if (known_ !== undefined) return known_
    const found = { values: valuesOf(column, cells[at]!), fits: fitsInto(column, cells[at]!) }
    read.set(id, found)
    return found
  }
  const pairs = columns.flatMap((column) => {
    const own = valuesOf(
      column,
      known.map((row) => row[column.key] ?? ''),
    )
    return ats.map((at) => {
      const named = alike(heads[at] ?? '', column.name)
      const { values: theirs, fits } = theirsAs(column, at)
      const said = shared(own, theirs)
      const telling = Math.min(own.size, theirs.size) >= TELLING || said === 1 ? said : said / 2
      return { key: column.key, at, worth: Math.max(named, telling * 0.95) * fits }
    })
  })
  const to = new Map<number, string>()
  const taken = new Set<string>()
  for (const { key, at, worth } of pairs.toSorted((a, b) => b.worth - a.worth || a.at - b.at)) {
    if (worth < LEAST || to.has(at) || taken.has(key)) continue
    to.set(at, key)
    taken.add(key)
  }
  const free = ats.filter((at) => !to.has(at))
  // a dictionary with nothing in it yet takes the names of the file for its own
  const name = columns.find(({ role }) => role === 'name')
  const empty = known.length === 0
  const names = name === undefined || taken.has(name.key) ? undefined : namesAt(heads, rows, free)
  /** where the names stand, whether the file calls them as the dictionary does or not */
  const called = names ?? ats.find((at) => name !== undefined && to.get(at) === name.key)
  return ats.map((at): Mapping => {
    const known_ = to.get(at)
    if (known_ !== undefined) return { at, to: known_ }
    // a name set in two lines is one name
    const head = heads[at]?.replace(/\s+/gu, ' ').trim() || nameless(at)
    if (at === names) {
      return empty
        ? { at, to: null, as: { name: head, kind: 'text', role: 'name' } }
        : { at, to: name!.key }
    }
    // a list that is kept already has the columns somebody wanted: more are for them to ask for
    if (!empty) return { at, to: null }
    return called !== undefined && callsThem(cells[called]!, cells[at]!)
      ? { at, to: null, as: { name: head, kind: 'text', role: 'other-names' } }
      : { at, to: null, as: { name: head, role: null, ...kindOf(cells[at]!) } }
  })
}
