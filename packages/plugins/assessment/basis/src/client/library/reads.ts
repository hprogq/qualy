import { pageNumber } from '@qualy/api-kit/schema'

// What the pages of the library ask, as their addresses say it. Read by a page
// as it is open and by the server drawing it, which must ask the same.

const ROWS = '50'
/** charters that were found stand with their clauses, and are more to look through */
const FOUND = '20'

export interface ShelfPlace {
  /** all there is, what waits, what others offer, or one unit's */
  readonly at: string
  readonly search: string
  /** the list the other way round: what has been there longest first */
  readonly oldest: boolean
  readonly page: number
}

/** what was brought in and nobody has published */
export const PENDING = 'pending'
export const OFFERED = 'shared'

export const placeOf = (get: (key: string) => string): ShelfPlace => ({
  at: get('at'),
  search: get('search').trim(),
  oldest: get('order') === 'oldest',
  page: pageNumber(get('page')),
})

/** what an address says in the order the page writes it, with nothing for what is as usual */
export const ORDER = 'order'
export const turned = (oldest: boolean): string => (oldest ? '' : 'oldest')

const within = (at: string) =>
  at === OFFERED ? { offered: 'true' as const } : at === '' ? {} : { unit: at }
const inOrder = (oldest: boolean) => (oldest ? { order: 'oldest' as const } : {})
const sought = (search: string) => (search === '' ? {} : { search })

export const chartersRead = ({ at, oldest, page }: ShelfPlace) => ({
  query: { page: String(page), limit: ROWS, ...within(at), ...inOrder(oldest) },
})

export const foundRead = ({ at, search, page }: ShelfPlace) => ({
  query: { page: String(page), limit: FOUND, ...within(at), q: search },
})

export const dictionariesRead = ({ at, search, oldest, page }: ShelfPlace) => ({
  query: {
    page: String(page),
    limit: ROWS,
    ...within(at),
    ...sought(search),
    ...inOrder(oldest),
  },
})

export const pendingRead = ({ search, oldest, page }: ShelfPlace) => ({
  query: { page: String(page), limit: ROWS, ...sought(search), ...inOrder(oldest) },
})
