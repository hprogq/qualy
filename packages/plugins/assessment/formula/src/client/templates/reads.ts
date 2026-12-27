import { pageNumber } from '@qualy/api-kit/schema'
import { LINES } from '../list/reads.ts'

// What the page of the formulas others offer asks, as its address says it.
// Read by the page as it is open and by the server drawing it, which must ask
// the same.

export interface TemplatePlace {
  /** the version that is open; none for all of them */
  readonly template: string
  readonly search: string
  readonly page: number
}

export const templatePlaceOf = (get: (key: string) => string): TemplatePlace => ({
  template: get('template'),
  search: get('search').trim(),
  page: pageNumber(get('page')),
})

/** a page of the table, the newest first */
export const tableRead = ({ search, page }: Pick<TemplatePlace, 'search' | 'page'>) => ({
  query: { page: String(page), limit: LINES, ...(search === '' ? {} : { search }) },
})

/** what the contents are made of, which is the table's first page while nothing is looked for */
export const offeredRead = tableRead({ search: '', page: 1 })

export const templateRead = (versionId: string) => ({ params: { versionId } })
