import { pageNumber } from '@qualy/api-kit/schema'

// What the page of one's formulas asks, as its address says it. Read by the
// page as it is open and by the server drawing it, which must ask the same.

/** as many as stand in the contents and on a page of the table */
export const LINES = '200'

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

/** a page of the table: the ones in use, or whatever a search finds, put away or not */
export const tableRead = ({ search, page }: Pick<ListPlace, 'search' | 'page'>) => ({
  query: {
    page: String(page),
    limit: LINES,
    ...(search === '' ? { status: 'active' as const } : { search }),
  },
})

/** what the contents are made of, which is the table's first page while nothing is looked for */
export const activeRead = tableRead({ search: '', page: 1 })

export const archivedRead = { query: { page: '1', limit: LINES, status: 'archived' } } as const

export const formulaRead = (functionId: string) => ({ params: { functionId } })
