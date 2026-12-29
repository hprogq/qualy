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

/** a list from one of its rows on: the edition that is named, or the one the reader works with */
export const sheetRead = (dictionaryId: string, edition: string | null, from = 0) => ({
  params: { dictionaryId },
  query: {
    ...(edition === null ? {} : { edition }),
    ...(from === 0 ? {} : { from: String(from) }),
  },
})

export const comparisonRead = (
  dictionaryId: string,
  { from, to, page }: { readonly from: string; readonly to: string; readonly page: number },
) => ({
  params: { dictionaryId },
  query: { from, to, page: String(page), limit: String(PAGE) },
})
