import { Effect } from 'effect'
import { type Cells, type Column, readCells } from './columns.ts'
import {
  countDifferences,
  countRows,
  differencesOf,
  editionOf,
  pageOfRows,
  type RowChange,
} from './db.ts'
import { type Asked, windowOf } from './library.ts'

/** rows as whoever only reads them has them */
export interface ReadPage {
  readonly columns: readonly Column[]
  readonly items: readonly {
    readonly key: string
    readonly number: number
    readonly cells: Cells
  }[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

/** a page of an edition of a dictionary; null where there is no such edition */
export const readPage = Effect.fnUntraced(function* (
  tenantId: string,
  editionId: string,
  asked: Asked & { readonly search?: string | undefined },
) {
  const edition = yield* editionOf(tenantId, editionId)
  if (edition === null) return null
  const search = asked.search?.trim() ?? ''
  const total = yield* countRows(tenantId, edition, search)
  const { page, offset, size } = windowOf(asked, total)
  const rows = yield* pageOfRows(tenantId, edition, { search, limit: size, offset })
  return {
    columns: edition.columns,
    items: rows.map(({ key, number, cells }) => ({
      key,
      number,
      cells: readCells(edition.columns, cells).cells,
    })),
    total,
    page,
    pageSize: size,
  } satisfies ReadPage
})

export type { RowChange } from './db.ts'

/** a page of what is otherwise in one edition of a dictionary than in an earlier one */
export interface Compared {
  readonly added: number
  readonly removed: number
  readonly changed: number
  readonly from: readonly Column[]
  readonly to: readonly Column[]
  readonly items: readonly {
    readonly key: string
    readonly was: Cells | null
    readonly now: Cells | null
  }[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

interface Side {
  readonly number: number
  readonly columns: readonly Column[]
}

export const comparedPage = Effect.fnUntraced(function* (
  tenantId: string,
  dictionaryId: string,
  from: Side,
  to: Side,
  { how, ...asked }: Asked & { readonly how?: RowChange | undefined },
) {
  const counts = yield* countDifferences(tenantId, dictionaryId, from.number, to.number)
  const total = how === undefined ? counts.added + counts.removed + counts.changed : counts[how]
  const { page, offset, size } = windowOf(asked, total)
  const rows = yield* differencesOf(tenantId, dictionaryId, {
    from: from.number,
    to: to.number,
    how,
    limit: size,
    offset,
  })
  const readAs = (columns: readonly Column[], cells: Cells | null) =>
    cells === null ? null : readCells(columns, cells).cells
  return {
    ...counts,
    from: from.columns,
    to: to.columns,
    items: rows.map(({ key, was, now }) => ({
      key,
      was: readAs(from.columns, was),
      now: readAs(to.columns, now),
    })),
    total,
    page,
    pageSize: size,
  } satisfies Compared
})
