import type { BringPreview, ColumnKind, DictionaryColumn } from '../../api.ts'

// What becomes of a column of a file, as it is chosen from a list.
//
// A dictionary with rows in it has its columns: a column of the file goes
// into one of them, becomes a new one, or is left out. One with nothing in
// it yet takes the file's columns for its own, and what is chosen is which
// of them has the names.

export type BroughtColumn = BringPreview['columns'][number]

export interface Mapping {
  readonly at: number
  readonly to: string | null
  readonly as?: {
    readonly name: string
    readonly kind: ColumnKind
    readonly role: DictionaryColumn['role']
    readonly options?: readonly string[]
  }
}

export const NEW = 'new'
export const NONE = 'none'
export const NAMES = 'names'
export const OTHER_NAMES = 'other-names'
/** a column there is, as a choice of a list */
export const into = (key: string) => `to:${key}`

/** what is chosen for a column of the file */
export const choiceOf = ({ to, as }: Pick<Mapping, 'to' | 'as'>): string => {
  if (to !== null) return into(to)
  if (as === undefined) return NONE
  return as.role === 'name' ? NAMES : as.role === 'other-names' ? OTHER_NAMES : NEW
}

/** what a new column is called, where the file does not say it */
export const headOf = ({ name, at }: Pick<BroughtColumn, 'name' | 'at'>): string =>
  (name.trim() || String(at + 1)).slice(0, 63)

/** a column of the file as it was taken */
export const mappingOf = ({ at, to, as }: BroughtColumn): Mapping => ({
  at,
  to,
  ...(as === undefined ? {} : { as }),
})

/** the mappings once another choice was made for a column of the file */
export const chosen = (
  mappings: readonly Mapping[],
  column: BroughtColumn,
  choice: string,
): readonly Mapping[] =>
  mappings.map((before): Mapping => {
    const { at, to, as } = before
    if (at !== column.at) {
      // a column there is takes one column of the file, and the names stand in one
      if (to !== null && into(to) === choice) return { at, to: null }
      return choice === NAMES && as?.role === 'name'
        ? { at, to, as: { ...as, role: null } }
        : before
    }
    const name = headOf(column)
    switch (choice) {
      case NONE:
        return { at, to: null }
      case NEW:
        // what stood in it says what it is, whatever it was taken for before
        return { at, to: null, as: { name, kind: 'text', ...column.as, role: null } }
      case NAMES:
        return { at, to: null, as: { name, kind: 'text', role: 'name' } }
      case OTHER_NAMES:
        return { at, to: null, as: { name, kind: 'text', role: 'other-names' } }
      default:
        return { at, to: choice.slice(into('').length) }
    }
  })

/** the mappings once a new column is said to hold something else */
export const retyped = (
  mappings: readonly Mapping[],
  at: number,
  kind: ColumnKind,
): readonly Mapping[] =>
  mappings.map((one) =>
    one.at === at && one.as !== undefined ? { ...one, as: { ...one.as, kind } } : one,
  )
