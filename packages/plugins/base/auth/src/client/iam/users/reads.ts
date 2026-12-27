import { placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'

// What the page of people asks, as its address says it. Read by the page as it
// is open and by the server drawing it, which must ask the same.

/** as many people as a page of the table holds */
export const PEOPLE_ROWS = 50
/** the record of what was done about people */
export const LOG = 'log'

export interface PeoplePlace {
  /** empty for the people themselves, `LOG`, or another plugin's list by its id */
  readonly view: string
  /** who is open beside the list */
  readonly personId: string
  /** which of their sides, by its id; empty for who they are */
  readonly side: string
  /** only people with these numbers; none for whoever there is */
  readonly numbers: readonly string[]
  readonly table: TablePlace
}

export const peoplePlaceOf = (read: (key: string) => string): PeoplePlace => ({
  view: read('view'),
  personId: read('person'),
  side: read('side'),
  numbers: read('no')
    .split(',')
    .filter((one) => one !== ''),
  table: placeOf(read),
})

/**
 * A page of the people. Somebody a link led to is looked up in the list, which
 * then begins at the page they are on.
 */
export const peopleRead = (
  { numbers, table }: Pick<PeoplePlace, 'numbers' | 'table'>,
  focus: string,
) => ({
  query: {
    ...requestAt(table, PEOPLE_ROWS),
    ...(numbers.length === 0 ? {} : { numbers: numbers.join(',') }),
    ...(focus === '' || table.page > 1 ? {} : { focus }),
  },
})

export const personRead = (userId: string) => ({ params: { userId } })
