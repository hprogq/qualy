import { distinctGrams } from '../search/grams.ts'
import { type Cells, type Column, type ColumnKind, fit, kindOf, plainName } from './columns.ts'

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
  readonly as?: NewColumn
}

export interface NewColumn {
  readonly name: string
  readonly kind: ColumnKind
  readonly options?: readonly string[] | undefined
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

/** so many of the steps from one number to the next have to be one */
const STEPS = 0.95

/** whether a column only counts the rows: one, two, three */
export const ordinal = (cells: readonly string[]): boolean => {
  const said = cells.filter((cell) => cell !== '')
  if (said.length < 2 || said.length < cells.length * 0.9) return false
  const numbers = said.map((cell) =>
    /^\d{1,6}$/u.test(cell.normalize('NFKC').trim()) ? Number(cell.normalize('NFKC')) : Number.NaN,
  )
  if (numbers.some(Number.isNaN)) return false
  const steps = numbers.slice(1).filter((number, at) => number - numbers[at]! === 1).length
  return steps >= (numbers.length - 1) * STEPS
}

/** as many values as say what is in a column */
const SEEN_MOST = 2_000

const valuesOf = ({ kind }: Pick<Column, 'kind'>, cells: readonly string[]) => {
  const values = new Set<string>()
  for (const cell of cells.slice(0, SEEN_MOST)) {
    if (cell === '') continue
    const { value } = fit(kind, cell)
    values.add(plainName(value) || value)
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

/** what a column of a file would be as one of its own */
export const columnFrom = (head: string, at: number, cells: readonly string[]): NewColumn => ({
  // a name set in two lines is one name
  name: head.replace(/\s+/gu, ' ').trim() || nameless(at),
  ...kindOf(cells),
})

/**
 * A proposal for every column of a file: `heads` is what the file calls
 * them, `rows` what stands under it, `known` the rows the dictionary has. A
 * list that is kept already has the columns somebody wanted: what the file
 * has besides is left out until they ask for it.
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
    const id = `${String(at)} ${column.kind}`
    const before = read.get(id)
    if (before !== undefined) return before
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
    // the numbers a list is counted with are nothing it says
    if (worth < 1 && ordinal(cells[at]!)) continue
    to.set(at, key)
    taken.add(key)
  }
  return ats.map((at): Mapping => ({ at, to: to.get(at) ?? null }))
}
