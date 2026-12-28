import { pageNumber } from '@qualy/api-kit/schema'

// What the page of the library asks, as its address says it. Read by the page
// as it is open and by the server drawing it, which must ask the same.

const ROWS = '50'
export const NEEDS = ['attention', 'reading', 'proofreading', 'ready'] as const
export type Need = (typeof NEEDS)[number]

export interface LibraryPlace {
  /** everything, the files on their way in, what others offer, or one unit's */
  readonly at: string
  readonly search: string
  readonly need: Need | null
  readonly page: number
}

export const IMPORTS = 'imports'
export const OFFERED = 'shared'

export const placeOf = (get: (key: string) => string): LibraryPlace => ({
  at: get('at'),
  search: get('search').trim(),
  need: NEEDS.find((one) => one === get('need')) ?? null,
  page: pageNumber(get('page')),
})

export const chartersRead = ({
  at,
  search,
  page,
}: Pick<LibraryPlace, 'at' | 'search' | 'page'>) => ({
  query: {
    page: String(page),
    limit: ROWS,
    ...(at === OFFERED ? { offered: 'true' as const } : at === '' ? {} : { unit: at }),
    ...(search === '' ? {} : { search }),
  },
})

export const importsRead = ({ need, page }: Pick<LibraryPlace, 'need' | 'page'>) => ({
  query: { page: String(page), limit: ROWS, ...(need === null ? {} : { need }) },
})
