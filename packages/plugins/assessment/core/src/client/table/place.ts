import { narrowingsOf, orderOf, type TableOrder } from '../../claims-table/columns.ts'

// Where a reader is in a table of claims: what it is narrowed to, in which
// order, on which page and with which fields. All of it is in the address, so
// a table is left and come back to as it was, and can be sent to somebody.

/** a stretch of a scale; an end left open is null */
export interface Stretch {
  readonly from: number | null
  readonly to: number | null
}
/** what a column is narrowed to: some of its values, or a stretch of its scale */
export type Chosen = readonly string[] | Stretch
export type Filter = Readonly<Record<string, Chosen>>

export interface TablePlace {
  readonly search: string
  readonly filter: Filter
  /** null for the order the table has by itself */
  readonly sort: TableOrder | null
  readonly unitId: string | null
  readonly page: number
  /** the fields shown; null until somebody chooses */
  readonly fields: readonly string[] | null
}

/** how many rows a page of a table holds */
export const PAGE_ROWS = 50

/** what the place is called in the address, one parameter each */
export const PLACE_KEYS = ['q', 'f', 'sort', 'unit', 'page', 'cols'] as const

/** any column is known to the address: the server leaves out those the table does not have */
const ANY: ReadonlySet<string> = { has: () => true } as unknown as ReadonlySet<string>

const filterOf = (text: string): Filter =>
  Object.fromEntries(
    (narrowingsOf(text, ANY) ?? []).map((one) => [
      one.column,
      'values' in one ? one.values : { from: one.from, to: one.to },
    ]),
  )

/** the place an address names; what it cannot mean is left out of it */
export const placeOf = (read: (key: string) => string | null | undefined): TablePlace => {
  const said = (key: (typeof PLACE_KEYS)[number]) => read(key) ?? ''
  const sort = said('sort')
  const page = Number(said('page'))
  const fields = said('cols')
  return {
    search: said('q').slice(0, 200),
    filter: filterOf(said('f')),
    sort: sort === '' ? null : orderOf(sort, ANY, { column: sort, down: false }),
    unitId: said('unit') === '' ? null : said('unit'),
    page: Number.isInteger(page) && page > 1 ? page : 1,
    fields: fields === '' ? null : fields.split(','),
  }
}

/** a filter as it is written in the address and asked for */
export const filterText = (filter: Filter): string => {
  const columns = Object.entries(filter).filter(([, chosen]) =>
    Array.isArray(chosen)
      ? chosen.length > 0
      : (chosen as Stretch).from !== null || (chosen as Stretch).to !== null,
  )
  return columns.length === 0 ? '' : JSON.stringify(Object.fromEntries(columns))
}

const sortText = (sort: TableOrder | null): string =>
  sort === null ? '' : `${sort.down ? '-' : ''}${sort.column}`

/** a change of place as the address keeps it; what it does not mention stays */
export const placeChange = (next: Partial<TablePlace>): Record<string, string> => ({
  ...(next.search === undefined ? {} : { q: next.search }),
  ...(next.filter === undefined ? {} : { f: filterText(next.filter) }),
  ...(next.sort === undefined ? {} : { sort: sortText(next.sort) }),
  ...(next.unitId === undefined ? {} : { unit: next.unitId ?? '' }),
  ...(next.fields === undefined ? {} : { cols: next.fields?.join(',') ?? '' }),
  // anything that changes which claims there are begins at the first of them
  page: next.page === undefined || next.page === 1 ? '' : String(next.page),
})

/** what a table is asked for at a place, the same on the server and in the browser */
export const requestAt = (place: TablePlace, limit: number) => {
  const filter = filterText(place.filter)
  return {
    page: String(place.page),
    limit: String(limit),
    ...(place.search.trim() === '' ? {} : { search: place.search.trim() }),
    ...(filter === '' ? {} : { filter }),
    ...(place.sort === null ? {} : { sort: sortText(place.sort) }),
    ...(place.unitId === null ? {} : { unitId: place.unitId }),
  }
}

/** whether anything narrows the table at all */
export const isNarrowed = ({ search, filter, unitId }: TablePlace): boolean =>
  search.trim() !== '' || unitId !== null || filterText(filter) !== ''

/** a value chosen in a column, or no longer */
export const toggled = (filter: Filter, column: string, value: string): Filter => {
  const now = filter[column]
  const values = Array.isArray(now) ? (now as readonly string[]) : []
  return {
    ...filter,
    [column]: values.includes(value) ? values.filter((one) => one !== value) : [...values, value],
  }
}

/** a column narrowed to nothing in particular */
export const cleared = (filter: Filter, column: string): Filter =>
  Object.fromEntries(Object.entries(filter).filter(([key]) => key !== column))
