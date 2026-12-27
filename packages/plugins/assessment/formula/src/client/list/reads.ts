import { pageNumber } from '@qualy/api-kit/schema'

// What the page of one's formulas asks, as its address says it. Read by the
// page as it is open and by the server drawing it, which must ask the same.

/** as many as stand in the contents; whoever has more finds them in the table */
const CONTENTS = '200'

export interface ListPlace {
  /** the formula that is open; none for all of them */
  readonly formula: string
  readonly search: string
  readonly page: number
}

export const listPlaceOf = (get: (key: string) => string): ListPlace => ({
  formula: get('formula'),
  search: get('search').trim(),
  page: pageNumber(get('page')),
})

/** the ones in use, the latest first; the table is made of the same while nothing is looked for */
export const activeRead = { query: { page: '1', limit: CONTENTS, status: 'active' } } as const

export const archivedRead = { query: { page: '1', limit: CONTENTS, status: 'archived' } } as const

/** a search goes through all there are, put away or not */
export const searchRead = ({ search, page }: ListPlace) => ({
  query: { page: String(page), search },
})

export const formulaRead = (functionId: string) => ({ params: { functionId } })
