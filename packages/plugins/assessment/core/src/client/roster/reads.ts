import { Schema } from 'effect'
import { MAX_PAGE_SIZE } from '@qualy/api-kit'
import { uuidInput } from '@qualy/api-kit/schema'
import { MOVED_AS, type MovedAs } from '../../roster/kinds.ts'
import { isNarrowed, PAGE_ROWS, placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'
import { numbersListed } from './numbers-listed.ts'

// What the page of a round's people reads, and with what.
//
// One module for the page and for the server that reads its first screen on
// its behalf (RosterPage.server.tsx): the inputs are part of each read's cache
// key, so the address is read the same way on both sides, and what a server
// read is what the page finds.

/** the people, whom the organization has elsewhere by now, whoever was taken off, and what was done */
export const ROSTER_TABS = ['people', 'moved', 'removed', 'changes'] as const
export type RosterTab = (typeof ROSTER_TABS)[number]

export interface RosterPlace {
  readonly tab: RosterTab
  /** what the list is narrowed to; the page is of whichever tab is open */
  readonly table: TablePlace
  /** only whoever has one of these numbers */
  readonly numbers: readonly string[]
  /** what became of the people the organization has elsewhere, where only one of it is asked for */
  readonly kind: MovedAs | null
  /** the person who is open over the page, and the one of their claims that is */
  readonly personId: string | null
  readonly claimId: string | null
}

const isId = Schema.is(uuidInput)
const idOr = (said: string): string | null => (isId(said) ? said : null)

/** the place an address names; what it cannot mean is left out of it */
export const rosterPlaceOf = (read: (key: string) => string | null | undefined): RosterPlace => {
  const said = (key: string) => read(key) ?? ''
  const personId = idOr(said('participant'))
  return {
    tab: ROSTER_TABS.find((one) => one === said('tab')) ?? 'people',
    table: placeOf(read),
    numbers: numbersListed(said('no').split(',')),
    kind: MOVED_AS.find((one) => one === said('kind')) ?? null,
    personId,
    // a claim is opened from whose it is
    claimId: personId === null ? null : idOr(said('claim')),
  }
}

/** whether people are looked for by anything but where they stand, which is chosen beside the list */
export const isSought = ({ table, numbers }: Pick<RosterPlace, 'table' | 'numbers'>): boolean =>
  numbers.length > 0 || isNarrowed({ ...table, unitId: null })

export const ROSTER_ROWS = PAGE_ROWS

/** whom the words and the unit are about, on every tab alike */
const soughtAt = ({ search, unitId }: TablePlace) => ({
  ...(unitId === null ? {} : { unitId }),
  ...(search.trim() === '' ? {} : { search: search.trim() }),
})
const pageAt = ({ page }: TablePlace) => ({ page: String(page), limit: String(ROSTER_ROWS) })

/** the people; how they stand is told over every tab, so they are read on each of them */
export const peopleRead = (batchId: string, { tab, table, numbers }: RosterPlace) => ({
  params: { batchId },
  query: {
    ...requestAt(tab === 'people' ? table : { ...table, page: 1 }, ROSTER_ROWS),
    ...(numbers.length === 0 ? {} : { numbers: numbers.join(',') }),
  },
})

export const besideRead = (batchId: string, { table }: RosterPlace) => ({
  params: { batchId },
  query: soughtAt(table),
})

export const movedRead = (batchId: string, { table, kind }: RosterPlace) => ({
  params: { batchId },
  query: { ...pageAt(table), ...soughtAt(table), ...(kind === null ? {} : { kind }) },
})

export const removedRead = (batchId: string, { table }: RosterPlace) => ({
  params: { batchId },
  query: { ...pageAt(table), ...soughtAt(table) },
})

export const changesRead = (batchId: string, { table }: RosterPlace) => ({
  params: { batchId },
  query: soughtAt(table),
})

/** every claim of one person, a page of them at a time; hardly anybody has more than one */
export const personClaimsRead = (batchId: string, personId: string, page = 1) => ({
  params: { batchId },
  query: {
    people: [personId],
    page: String(page),
    limit: String(MAX_PAGE_SIZE),
  },
})
