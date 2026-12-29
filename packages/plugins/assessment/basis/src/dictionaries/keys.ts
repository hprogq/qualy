import { type Cells, type Column, fit, grouped, kindOf, plainName } from './columns.ts'

// What tells one row of a list from every other: one column, or several
// together. A list of prizes may have a prize twice, once to each level of
// it, and is still a list without anything in it twice.

/** what a row is by the columns of the key, however they are written; empty where they say nothing */
export const keyOf = (primes: readonly Pick<Column, 'key' | 'kind'>[], cells: Cells): string => {
  const parts = primes.map(({ key, kind }) => {
    const said = cells[key] ?? ''
    return plainName(fit(kind, said).value) || said.trim()
  })
  return parts.every((part) => part === '') ? '' : parts.join('\u0000')
}

export const primesOf = (columns: readonly Column[]): readonly Column[] =>
  columns.filter(({ prime }) => prime)

/** the rows the key does not tell apart, by what they have in common */
export const repeatedIn = <A extends { readonly cells: Cells }>(
  columns: readonly Column[],
  rows: Iterable<A>,
): readonly (readonly A[])[] => {
  const primes = primesOf(columns)
  return [...grouped(rows, ({ cells }) => keyOf(primes, cells))].flatMap(([key, all]) =>
    key === '' || all.length < 2 ? [] : [all],
  )
}

/** as many columns as are tried together, and as many as may be a part of a key */
const TOGETHER = 3
const TRIED = 10
/** as many rows as show which columns are worth being tried */
const SHOWN = 2_000
/** a list longer than this is told apart by two columns, or by nobody in a moment */
const LONG = 5_000

/** whether a column names things: words, and not a figure, a day or a choice among few */
export const naming = (cells: readonly string[]): boolean =>
  kindOf(cells).kind === 'text' && cells.some((cell) => /\p{L}{2}/u.test(cell))

const combinations = (all: readonly number[], size: number): readonly (readonly number[])[] =>
  size === 0
    ? [[]]
    : all.flatMap((one, at) =>
        combinations(all.slice(at + 1), size - 1).map((rest) => [one, ...rest]),
      )

/** so much of a column has to be written for it to tell a row by, and for it to help another */
const WRITTEN = 0.98
const HELPS = 0.9
/** as many rows as may be there twice by mistake before one column is not enough */
const TWICE = 0.05

/**
 * The columns that tell every row from every other, by their places: what the
 * things are called, and beside it the fewest others there have to be. A
 * prize that is in the list once to each level of it is told by its name and
 * the level. A few that are there twice make no longer key: that is for
 * somebody to look at, and not to be explained away.
 */
export const keyAmong = (rows: readonly (readonly string[])[]): readonly number[] => {
  const wide = rows[0]?.length ?? 0
  if (wide === 0) return []
  const plain = rows.map((row) => row.map((cell) => plainName(cell) || cell.trim()))
  const shown = plain.slice(0, SHOWN)
  const many = Math.max(1, shown.length)
  const worth = Array.from({ length: wide }, (_, at) => {
    const cells = shown.map((row) => row[at]!)
    return {
      at,
      full: cells.filter((cell) => cell !== '').length / many,
      apart: new Set(cells).size / many,
      names: naming(rows.slice(0, SHOWN).map((row) => row[at]!.trim())),
    }
  })
    // one with nothing in it for some of the rows says nothing of those, and of two
    // that are as good the first is, since that is where people put it
    .toSorted(
      (a, b) =>
        Number(b.full >= WRITTEN) - Number(a.full >= WRITTEN) ||
        Math.round(b.apart * 20) - Math.round(a.apart * 20) ||
        a.at - b.at,
    )
  const base = worth.find(({ names, apart }) => names && apart >= 0.4) ?? worth[0]!
  const told = (ats: readonly number[]) =>
    new Set(plain.map((row) => ats.map((at) => row[at]!).join('\u0000'))).size
  /** a row that is there again word for word is told from itself by nothing */
  const all = new Set(plain.map((row) => row.join('\u0000'))).size
  if (told([base.at]) >= all - Math.max(1, all * TWICE)) return [base.at]
  const others = worth
    .filter(({ at, full }) => at !== base.at && full >= HELPS)
    .map(({ at }) => at)
    .slice(0, TRIED)
  const reach = (plain.length > LONG ? TOGETHER - 1 : TOGETHER) - 1
  for (let size = 1; size <= Math.min(reach, others.length); size++) {
    const found = combinations(others, size)
      .map((more) => ({ ats: [base.at, ...more], told: told([base.at, ...more]) }))
      .toSorted((a, b) => b.told - a.told)[0]
    if (found !== undefined && found.told >= all * WRITTEN) {
      return found.ats.toSorted((a, b) => a - b)
    }
  }
  return [base.at]
}
