import type { ActLogContext } from '@qualy/ui-contract'
import { placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'

// What the page of people asks, as its address says it. Read by the page as it
// is open and by the server drawing it, which must ask the same.

/** as many people as a page of the table holds */
export const PEOPLE_ROWS = 50
/** the record of what was done about people */
export const LOG = 'log'
export const PEOPLE_LOG = { kinds: ['auth.user'] } satisfies ActLogContext
/** the list of everybody, which is opened in the hand: the page begins with its contents there */
export const EVERYBODY = 'all'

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
  /** the unit whose parts the contents are of, in the hand; empty for all of them */
  readonly within: string
  /** whether a list is open; in the hand it is the contents until one is */
  readonly listed: boolean
}

export const peoplePlaceOf = (read: (key: string) => string): PeoplePlace => {
  const view = read('view')
  const personId = read('person')
  const numbers = read('no')
    .split(',')
    .filter((one) => one !== '')
  const table = placeOf(read)
  return {
    view: view === EVERYBODY ? '' : view,
    personId,
    side: read('side'),
    numbers,
    table,
    within: read('within'),
    listed:
      view !== '' ||
      table.unitId !== null ||
      numbers.length > 0 ||
      Object.keys(table.filter).length > 0 ||
      // whom the contents have found is turned through there, and opened over them
      (table.search === '' && (table.page > 1 || personId !== '')),
  }
}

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

/** the first page of everybody, as the page begins: how many there are, and at which units */
export const everybodyRead = peopleRead(
  peoplePlaceOf(() => ''),
  '',
)
