import type { ApiResult } from '@qualy/web-runtime/api'
import type { Cells, Column } from '../../../dictionaries/columns.ts'
import { columnFrom } from '../../../dictionaries/matching.ts'
import { type Merged, mergeIn } from '../../../dictionaries/merging.ts'
import type { basisApi } from '../../api.ts'
import { newColumnKey, newRowKey, type Row, says, type Sheet } from '../sheet/state.ts'

// A list out of a file going into the one that is open.

/** what a file has as one list, read whole */
export type Listed = Pick<
  ApiResult<typeof basisApi, 'assessmentBasis', 'listDictionaryImportRows'>,
  'columns' | 'rows'
>

/** where a column of the file goes, as a choice among others */
export const NEW = 'new'
export const NONE = 'none'
export const into = (key: string) => `key ${key}`

export interface Brought {
  readonly sheet: Sheet
  /** what that did to the rows */
  readonly merged: Merged
}

/** where every column of the file goes: into one of the list, into a new one, or nowhere */
export const broughtInto = (
  sheet: Sheet,
  listed: Listed,
  choices: readonly string[],
  importId: string,
): Brought => {
  const fresh: Column[] = []
  const keys = choices.map((choice, at) => {
    if (choice === NONE) return null
    if (choice !== NEW) return choice.slice(into('').length)
    const key = newColumnKey()
    const cells = listed.rows.map((row) => row[at] ?? '')
    const { options, ...column } = columnFrom(listed.columns[at]!.name, at, cells)
    fresh.push({
      ...column,
      key,
      prime: false,
      ...(options === undefined ? {} : { options: [...options] }),
    })
    return key
  })
  const brought = listed.rows.map((row): Cells =>
    Object.fromEntries(
      keys.flatMap((key, at) =>
        key === null || (row[at] ?? '') === '' ? [] : [[key, row[at]!] as const],
      ),
    ),
  )
  const published = sheet.rows.some(({ was }) => was !== undefined)
  // the empty lines a list begins with make way for what is brought into it
  const rows = sheet.rows.filter((row) => says(sheet.columns, row))
  const merged = mergeIn({
    columns: [...sheet.columns, ...fresh],
    rows,
    brought,
    newKey: newRowKey,
  })
  const there = new Set(rows.map(({ key }) => key))
  return {
    merged,
    sheet: {
      columns: merged.columns,
      rows: merged.rows.map((row): Row =>
        there.has(row.key) || !published ? row : { ...row, was: null },
      ),
      imports: [...sheet.imports, importId],
    },
  }
}
