import { pageNumber } from '@qualy/api-kit/schema'
import { OFFERED } from '../library/reads.ts'

// What the pages of the dictionaries ask, as their addresses say it. Read by a
// page as it is open and by the server drawing it, which must ask the same.

export const PAGE = 50

export interface ListPlace {
  /** every dictionary, what others offer, or one unit's */
  readonly at: string
  readonly search: string
  readonly page: number
}

export const listPlaceOf = (get: (key: string) => string): ListPlace => ({
  at: get('at'),
  search: get('search').trim(),
  page: pageNumber(get('page')),
})

export const dictionariesRead = ({ at, search, page }: ListPlace) => ({
  query: {
    page: String(page),
    limit: String(PAGE),
    ...(at === OFFERED ? { offered: 'true' as const } : at === '' ? {} : { unit: at }),
    ...(search === '' ? {} : { search }),
  },
})

export const dictionaryRead = (dictionaryId: string) => ({ params: { dictionaryId } })

/** a page of rows: of the edition that is named, or of the one the reader works with */
export interface RowsPlace {
  readonly edition: string | null
  readonly search: string
  readonly page: number
}

export const rowsRead = (dictionaryId: string, { edition, search, page }: RowsPlace) => ({
  params: { dictionaryId },
  query: {
    page: String(page),
    limit: String(PAGE),
    ...(edition === null ? {} : { edition }),
    ...(search === '' ? {} : { search }),
  },
})

/** as many names that stand on several rows at once; each is a table of its own */
export const REPEATED = 20

export const repeatedRead = (dictionaryId: string, page: number) => ({
  params: { dictionaryId },
  query: { page: String(page), limit: String(REPEATED) },
})

export const comparisonRead = (
  dictionaryId: string,
  { from, to, page }: { readonly from: string; readonly to: string; readonly page: number },
) => ({
  params: { dictionaryId },
  query: { from, to, page: String(page), limit: String(PAGE) },
})
