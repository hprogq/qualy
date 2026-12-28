import { namesIn } from '../../../dictionaries/columns.ts'
import type { DictionaryColumn, DictionaryRow } from '../../api.ts'

// What several rows of one name say together, and where they say two things.

/** the different things they say in one column, in their order */
export const saidIn = (rows: readonly DictionaryRow[], key: string): readonly string[] => [
  ...new Set(rows.map(({ cells }) => cells[key] ?? '').filter((cell) => cell !== '')),
]

/** whether they do not all say the same in it, an empty cell among them */
export const differsIn = (rows: readonly DictionaryRow[], key: string): boolean =>
  new Set(rows.map(({ cells }) => cells[key] ?? '')).size > 1

/** the columns in which they say two things, one of which is to stay */
export const disputedIn = (
  columns: readonly DictionaryColumn[],
  rows: readonly DictionaryRow[],
): readonly DictionaryColumn[] =>
  // everything a row is called besides its name stays, whichever of them says it
  columns.filter(({ key, role }) => role !== 'other-names' && saidIn(rows, key).length > 1)

/** the one row they become: the first that says anything, unless another was chosen */
export const togetherOf = (
  columns: readonly DictionaryColumn[],
  rows: readonly DictionaryRow[],
  chosen: Readonly<Record<string, string>> = {},
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    columns.flatMap(({ key, role }) => {
      const said = saidIn(rows, key)
      if (said.length === 0) return []
      const cell =
        role === 'other-names'
          ? [...new Set(said.flatMap(namesIn))].join('、')
          : (chosen[key] ?? said[0]!)
      return [[key, cell] as const]
    }),
  )
