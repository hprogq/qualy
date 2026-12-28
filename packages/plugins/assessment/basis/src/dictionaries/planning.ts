import { type Cells, type Column, fit, grouped, nameColumn, plainName } from './columns.ts'
import type { Mapping } from './matching.ts'

// What a file would do to a dictionary, row by row, before it does it.
//
// A row is the one it was by its name, however the name is written. One name
// on several lines is brought in as often as it is there, and pointed out:
// which of them is right is not for a program to say.

export interface KnownRow {
  readonly key: string
  readonly position: number
  readonly revision: number
  readonly cells: Cells
}

export interface Plan {
  readonly columns: readonly Column[]
  readonly fresh: readonly Cells[]
  readonly changed: readonly (KnownRow & { readonly to: Cells })[]
  /** how many rows say what is there already */
  readonly same: number
  /** how many names stand on more than one row once it is done */
  readonly repeated: number
  /** rows that say something and have no name to say it of; they are left out */
  readonly nameless: number
  /** how many rows the file has, but for its head */
  readonly rows: number
}

/** the columns once a file is in: the ones there are, and what it brings */
export const columnsAfter = (
  columns: readonly Column[],
  mappings: readonly Mapping[],
  newKey: () => string,
): { readonly columns: readonly Column[]; readonly keys: ReadonlyMap<number, string> } => {
  const keys = new Map<number, string>()
  const after = [...columns]
  for (const { at, to, as } of mappings) {
    if (to !== null) {
      if (columns.some(({ key }) => key === to)) keys.set(at, to)
      continue
    }
    if (as === undefined) continue
    const key = newKey()
    keys.set(at, key)
    after.push({
      key,
      name: as.name,
      kind: as.role === null ? as.kind : 'text',
      role: as.role,
      ...(as.kind === 'choice' && as.role === null ? { options: [...(as.options ?? [])] } : {}),
    })
  }
  // one that brings names of its own takes the place of the one that had none
  const brought = after.slice(columns.length).find(({ role }) => role === 'name')
  if (brought === undefined) return { columns: after, keys }
  const rest = after.filter((column) => column.role !== 'name' || column === brought)
  return { columns: [brought, ...rest.filter((column) => column !== brought)], keys }
}

/** whether two rows say the same, each by the kind of its column */
export const sameCells = (columns: readonly Column[], one: Cells, other: Cells): boolean =>
  columns.every(({ key, kind }) => {
    const [a, b] = [one[key] ?? '', other[key] ?? '']
    return a === b || fit(kind, a).value === fit(kind, b).value
  })

/** how many names stand on more than one row */
export const repeatedNames = (names: Iterable<string>): number =>
  [...grouped(names, plainName)].filter(([name, all]) => name !== '' && all.length > 1).length

/** as many rows of one name as are looked through for the one that says the same already */
const ALIKE_MOST = 20

export const planOf = (input: {
  /** the columns the dictionary will have, and which of them each column of the file fills */
  readonly columns: readonly Column[]
  readonly keys: ReadonlyMap<number, string>
  readonly known: readonly KnownRow[]
  /** what stands under the head */
  readonly rows: readonly (readonly string[])[]
  /** whether the file has the last word on a row that is there already */
  readonly existing: 'update' | 'keep'
}): Plan => {
  const { columns, keys, known, rows, existing } = input
  const name = nameColumn(columns)?.key ?? ''
  const waiting = grouped(known, (row) => plainName(row.cells[name] ?? ''))
  const fresh: Cells[] = []
  const changed: (KnownRow & { readonly to: Cells })[] = []
  let same = 0
  let nameless = 0
  for (const row of rows) {
    const cells = Object.fromEntries(
      [...keys].flatMap(([at, key]) => {
        const cell = row[at]?.trim() ?? ''
        return cell === '' ? [] : [[key, cell] as const]
      }),
    )
    const plain = plainName(cells[name] ?? '')
    if (plain === '') {
      if (Object.keys(cells).length > 0) nameless += 1
      continue
    }
    // of several rows of one name it is the one that says the same already, or else the next
    const others = waiting.get(plain) ?? []
    const alike = others
      .slice(0, ALIKE_MOST)
      .findIndex((one) => sameCells(columns, one.cells, { ...one.cells, ...cells }))
    const [there] = others.splice(Math.max(0, alike), 1)
    if (there === undefined) {
      fresh.push(cells)
      continue
    }
    // an empty cell says nothing, and takes nothing away
    const to = { ...there.cells, ...cells }
    if (existing === 'keep' || sameCells(columns, there.cells, to)) same += 1
    else changed.push({ ...there, to })
  }
  const after = new Map(changed.map(({ key, to }) => [key, to]))
  return {
    columns,
    fresh,
    changed,
    same,
    nameless,
    rows: rows.length,
    repeated: repeatedNames([
      ...known.map((row) => (after.get(row.key) ?? row.cells)[name] ?? ''),
      ...fresh.map((cells) => cells[name] ?? ''),
    ]),
  }
}
