import { type Cells, type Column, fit, grouped, OPTIONS_MOST } from './columns.ts'
import { keyOf, primesOf } from './keys.ts'

// A list brought into one that is there.
//
// A row is the one it was by its key, however that is written. What the list
// says of it and nobody has written yet is filled in; what is written there
// otherwise stays, with what the list has offered beside it until somebody
// says which of the two it is.

/** a row as it stands on somebody's page */
export interface SheetRow {
  readonly key: string
  /** where it stands among the others */
  readonly position: number
  readonly cells: Cells
  /** what a file has otherwise for a cell, by the key of its column, until somebody decides */
  readonly offered?: Cells
}

export interface Merged {
  readonly rows: readonly SheetRow[]
  readonly columns: readonly Column[]
  readonly fresh: number
  readonly filled: number
  /** rows with at least one cell somebody has to decide about */
  readonly differing: number
  readonly same: number
}

const sameSaid = ({ kind }: Pick<Column, 'kind'>, one: string, other: string): boolean =>
  one === other || fit(kind, one).value === fit(kind, other).value

/** as many rows of one key as are looked through for the one that says the same already */
const ALIKE_MOST = 20

/** a cell for a column that is chosen from says what may be chosen from then on */
export const withOptions = (
  columns: readonly Column[],
  brought: Iterable<Cells>,
): readonly Column[] => {
  const chosen = columns.filter(({ kind }) => kind === 'choice')
  if (chosen.length === 0) return columns
  const options = new Map(chosen.map(({ key, options = [] }) => [key, new Set(options)]))
  for (const cells of brought) {
    for (const [key, own] of options) {
      const cell = cells[key]?.trim() ?? ''
      if (cell !== '' && own.size < OPTIONS_MOST) own.add(cell)
    }
  }
  const after = columns.map((column) => {
    const own = options.get(column.key)
    return own === undefined || own.size === (column.options ?? []).length
      ? column
      : { ...column, options: [...own] }
  })
  return after.every((column, at) => column === columns[at]) ? columns : after
}

export const mergeIn = (input: {
  readonly columns: readonly Column[]
  readonly rows: readonly SheetRow[]
  /** what the list says, by the keys of these columns; nothing for an empty cell */
  readonly brought: readonly Cells[]
  readonly newKey: () => string
}): Merged => {
  const { brought, newKey } = input
  const primes = primesOf(input.columns)
  const apart = new Set(primes.map(({ key }) => key))
  const byKey = new Map(input.columns.map((column) => [column.key, column]))
  const waiting = grouped(input.rows, ({ cells }) => keyOf(primes, cells))
  waiting.delete('')
  const changed = new Map<string, SheetRow>()
  const fresh: SheetRow[] = []
  let last = input.rows.reduce((most, { position }) => Math.max(most, position), 0)
  let [filled, differing, same] = [0, 0, 0]
  for (const cells of brought) {
    if (Object.keys(cells).length === 0) continue
    const others = waiting.get(keyOf(primes, cells)) ?? []
    const says = (row: SheetRow) =>
      Object.entries(cells).every(
        ([key, cell]) => apart.has(key) || sameSaid(byKey.get(key)!, row.cells[key] ?? '', cell),
      )
    // of several rows of one key it is the one that says the same already, or else the next
    const [there] = others.splice(Math.max(0, others.slice(0, ALIKE_MOST).findIndex(says)), 1)
    if (there === undefined) {
      last += 1
      fresh.push({ key: newKey(), position: last, cells })
      continue
    }
    const more: Record<string, string> = {}
    const otherwise: Record<string, string> = {}
    for (const [key, cell] of Object.entries(cells)) {
      const own = there.cells[key] ?? ''
      if (own === '') more[key] = cell
      // two ways to write what it is known by are one
      else if (!apart.has(key) && !sameSaid(byKey.get(key)!, own, cell)) otherwise[key] = cell
    }
    if (Object.keys(more).length > 0) filled += 1
    if (Object.keys(otherwise).length > 0) differing += 1
    if (Object.keys(more).length + Object.keys(otherwise).length === 0) {
      same += 1
      continue
    }
    const offered = { ...there.offered, ...otherwise }
    changed.set(there.key, {
      ...there,
      cells: { ...there.cells, ...more },
      ...(Object.keys(offered).length === 0 ? {} : { offered }),
    })
  }
  return {
    rows: [...input.rows.map((row) => changed.get(row.key) ?? row), ...fresh],
    columns: withOptions(input.columns, brought),
    fresh: fresh.length,
    filled,
    differing,
    same,
  }
}
