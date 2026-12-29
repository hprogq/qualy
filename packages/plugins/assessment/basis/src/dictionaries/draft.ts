import { Effect } from 'effect'
import type { Column } from './columns.ts'
import {
  addEdition,
  type By,
  changedRows,
  changeDictionary,
  changeEdition,
  columnsOf,
  type DictionaryRecord,
  type EditionRecord,
  editionOf,
} from './db.ts'
import { keyOf, primesOf } from './keys.ts'

// What is being changed of a dictionary: an edition nobody has published
// yet, begun with the first change and not before.

const same = (one: Column, other: Column | undefined): boolean =>
  other !== undefined &&
  one.name === other.name &&
  one.kind === other.kind &&
  one.prime === other.prime &&
  (one.options ?? []).join('\n') === (other.options ?? []).join('\n')

/** how many columns are new, otherwise or gone */
export const changedColumns = (before: readonly Column[], after: readonly Column[]): number => {
  const was = new Map(before.map((column) => [column.key, column]))
  const now = new Set(after.map(({ key }) => key))
  const altered = after.filter((column) => !same(column, was.get(column.key))).length
  const moved =
    altered === 0 &&
    before.length === after.length &&
    before.some(({ key }, at) => after[at]!.key !== key)
  return altered + before.filter(({ key }) => !now.has(key)).length + (moved ? 1 : 0)
}

/** the edition a change goes into; it is there from then on */
export const draftFor = Effect.fnUntraced(function* (
  tenantId: string,
  { id, name, currentEditionId, draftEditionId }: DictionaryRecord,
  by: By,
) {
  const open = draftEditionId === null ? null : yield* editionOf(tenantId, draftEditionId)
  if (open !== null) return open
  const current = currentEditionId === null ? null : yield* editionOf(tenantId, currentEditionId)
  const draft = yield* addEdition(
    tenantId,
    {
      dictionaryId: id,
      number: (current?.number ?? 0) + 1,
      name,
      columns: current?.columns ?? [],
      rows: current?.rows ?? 0,
      repeated: current?.repeated ?? 0,
      // whoever has read what is in force has read this
      revision: current?.revision ?? 1,
    },
    by,
  )
  yield* changeDictionary(tenantId, id, { draftEditionId: draft.id }, by)
  return draft
})

/** what an edition comes to after a change, written down with it */
export const recount = Effect.fnUntraced(function* (
  tenantId: string,
  { currentEditionId, id }: Pick<DictionaryRecord, 'id' | 'currentEditionId'>,
  draft: EditionRecord,
  by: By,
) {
  const { columns } = draft
  const primes = primesOf(columns)
  const rows = yield* columnsOf(
    tenantId,
    draft,
    primes.map(({ key }) => key),
  )
  const current = currentEditionId === null ? null : yield* editionOf(tenantId, currentEditionId)
  const changes =
    (yield* changedRows(tenantId, draft)) + changedColumns(current?.columns ?? [], columns)
  const keys = new Map<string, number>()
  for (const { said } of rows) {
    const key = keyOf(primes, Object.fromEntries(primes.map((one, at) => [one.key, said[at]!])))
    if (key !== '') keys.set(key, (keys.get(key) ?? 0) + 1)
  }
  const counts = {
    rows: rows.length,
    repeated: [...keys.values()].filter((many) => many > 1).length,
    changes,
  }
  yield* changeEdition(tenantId, draft.id, counts, by)
  yield* changeDictionary(tenantId, id, {}, by)
  return counts
})

export type Counts = Effect.Success<ReturnType<typeof recount>>
