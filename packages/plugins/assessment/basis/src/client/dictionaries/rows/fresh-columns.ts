import { type Column, COLUMNS_MOST } from '../../../dictionaries/columns.ts'
import { newColumnKey, type Sheet } from '../sheet/state.ts'
import * as m from '#messages'

/** new columns, called by the places they come to stand at */
export const freshColumns = (
  { columns }: Pick<Sheet, 'columns'>,
  many: number,
): readonly Column[] => {
  const names = new Set(columns.map(({ name }) => name))
  const fresh: Column[] = []
  for (let number = columns.length + 1; fresh.length < many; number++) {
    const name = m.fields_new({ number })
    if (names.has(name)) continue
    names.add(name)
    fresh.push({ key: newColumnKey(), name, kind: 'text', prime: false })
  }
  return fresh.slice(0, Math.max(0, COLUMNS_MOST - columns.length))
}
