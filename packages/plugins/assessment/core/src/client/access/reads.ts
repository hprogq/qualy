import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import {
  ACT_GROUP_NAMES,
  CHANGE_KINDS,
  CHANGE_STATES,
  DUTY_STANDINGS,
  LASTING,
  type MARKS,
  STAFF_STATES,
  TEMPORARY_STATES,
} from '../../access/kinds.ts'
import { BATCH_STAFF_CODES } from '../../permission-codes.ts'
import { numbersListed } from '../roster/numbers-listed.ts'
import { PAGE_ROWS } from '@qualy/web-table/place'

// What the page of a round's staff reads, and with what.
//
// One module for the page and for the server that reads its first screen on
// its behalf (StaffPage.server.tsx): the inputs are part of each read's cache
// key, so the address is read the same way on both sides, and what a server
// read is what the page finds.

/** the people, what the organization changed, what this round gave, who reviews where, and what was done */
export const STAFF_TABS = ['people', 'changes', 'temporary', 'duties', 'acts'] as const
export type StaffTab = (typeof STAFF_TABS)[number]

export type StaffState = (typeof STAFF_STATES)[number]
export type Lasting = (typeof LASTING)[number]
export type ChangeState = (typeof CHANGE_STATES)[number]
export type ChangeKind = (typeof CHANGE_KINDS)[number]
export type TemporaryState = (typeof TEMPORARY_STATES)[number]
export type DutyStanding = (typeof DUTY_STANDINGS)[number]
export type ActGroup = (typeof ACT_GROUP_NAMES)[number]
/** how a capability of somebody's stands, or that it was lost */
export type MarkKind = (typeof MARKS)[number] | 'lost'

/** what is open over the page: somebody, a step of review at a unit, or one act */
export type Opened =
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'duty'; readonly id: string }
  | { readonly kind: 'act'; readonly id: string }

export interface StaffPlace {
  readonly tab: StaffTab
  readonly unitId: string | null
  readonly search: string
  readonly page: number
  /** only whoever has one of these numbers */
  readonly numbers: readonly string[]
  /** how somebody stands to the organization, where only one way of it is asked for */
  readonly state: StaffState | null
  readonly roleIds: readonly string[]
  readonly codes: readonly string[]
  readonly lasting: Lasting | null
  /** what was made of a change, and of which kind it is */
  readonly made: ChangeState
  readonly kind: ChangeKind | null
  readonly temporary: TemporaryState | null
  readonly standing: DutyStanding | null
  readonly group: ActGroup | null
  readonly opened: Opened | null
}

/** what the address calls each of them */
export const STAFF_KEYS = [
  'tab',
  'unit',
  'q',
  'page',
  'no',
  'state',
  'role',
  'can',
  'lasting',
  'made',
  'kind',
  'person',
  'duty',
  'act',
] as const
export type StaffKey = (typeof STAFF_KEYS)[number]

const isId = Schema.is(uuidInput)
const oneOf = <const Of extends readonly string[]>(all: Of, said: string): Of[number] | null =>
  all.find((one) => one === said) ?? null

/** the place an address names; what it cannot mean is left out of it */
export const staffPlaceOf = (read: (key: string) => string | null | undefined): StaffPlace => {
  const said = (key: StaffKey) => read(key) ?? ''
  const page = Number(said('page'))
  const tab = oneOf(STAFF_TABS, said('tab')) ?? 'people'
  // one parameter says how the open list is narrowed, whichever list that is
  const state = said('state')
  return {
    tab,
    unitId: isId(said('unit')) ? said('unit') : null,
    search: said('q').slice(0, 100),
    page: Number.isInteger(page) && page > 1 ? page : 1,
    numbers: numbersListed(said('no').split(',')),
    state: tab === 'people' ? oneOf(STAFF_STATES, state) : null,
    roleIds: said('role').split(',').filter(isId),
    codes: said('can')
      .split(',')
      .filter((code) => (BATCH_STAFF_CODES as readonly string[]).includes(code)),
    lasting: oneOf(LASTING, said('lasting')),
    made: oneOf(CHANGE_STATES, said('made')) ?? 'pending',
    kind: oneOf(CHANGE_KINDS, said('kind')),
    temporary: tab === 'temporary' ? oneOf(TEMPORARY_STATES, state) : null,
    standing: tab === 'duties' ? oneOf(DUTY_STANDINGS, state) : null,
    group: oneOf(ACT_GROUP_NAMES, said('kind')),
    opened: isId(said('person'))
      ? { kind: 'person', id: said('person') }
      : said('duty') !== ''
        ? { kind: 'duty', id: said('duty') }
        : said('act') !== ''
          ? { kind: 'act', id: said('act') }
          : null,
  }
}

export const STAFF_ROWS = PAGE_ROWS

const spelt = (search: string) => (search.trim() === '' ? {} : { search: search.trim() })
const at = (unitId: string | null) => (unitId === null ? {} : { unitId })
const pageAt = ({ page }: StaffPlace) => ({ page: String(page), limit: String(STAFF_ROWS) })

/** what a list of people is narrowed to, as an act on everybody it finds says it as well */
export const peopleFilterAt = (place: StaffPlace) => ({
  ...at(place.unitId),
  ...spelt(place.search),
  ...(place.state === null ? {} : { state: place.state }),
  ...(place.roleIds.length === 0 ? {} : { roleIds: [...place.roleIds] }),
  ...(place.codes.length === 0 ? {} : { codes: [...place.codes] }),
  ...(place.lasting === null ? {} : { lasting: place.lasting }),
})
export const changesFilterAt = (place: StaffPlace) => ({
  ...at(place.unitId),
  ...spelt(place.search),
  state: place.made,
  ...(place.kind === null ? {} : { kind: place.kind }),
  ...(place.roleIds.length === 0 ? {} : { roleIds: [...place.roleIds] }),
})
export const temporaryFilterAt = (place: StaffPlace) => ({
  ...at(place.unitId),
  ...spelt(place.search),
  ...(place.temporary === null ? {} : { state: place.temporary }),
})

/** whether the people are looked for by anything but the unit, which is chosen beside the list */
export const isSought = (place: StaffPlace): boolean =>
  place.numbers.length > 0 || Object.keys(peopleFilterAt({ ...place, unitId: null })).length > 0

export const contentsRead = (batchId: string, { unitId }: StaffPlace) => ({
  params: { batchId },
  query: at(unitId),
})
export const peopleRead = (batchId: string, place: StaffPlace) => ({
  params: { batchId },
  query: { ...pageAt(place), ...peopleFilterAt(place) },
})
/** the same list for the numbers somebody pasted, which are more than an address has room for */
export const numberedRead = (batchId: string, place: StaffPlace) => ({
  params: { batchId },
  payload: {
    numbers: [...place.numbers],
    ...at(place.unitId),
    page: place.page,
    limit: STAFF_ROWS,
  },
})
export const changesRead = (batchId: string, place: StaffPlace) => ({
  params: { batchId },
  query: { ...pageAt(place), ...changesFilterAt(place) },
})
export const temporaryRead = (batchId: string, place: StaffPlace) => ({
  params: { batchId },
  query: { ...pageAt(place), ...temporaryFilterAt(place) },
})
export const dutiesRead = (batchId: string, place: StaffPlace) => ({
  params: { batchId },
  query: {
    ...pageAt(place),
    ...at(place.unitId),
    ...spelt(place.search),
    ...(place.standing === null ? {} : { standing: place.standing }),
  },
})
export const actsRead = (batchId: string, place: StaffPlace) => ({
  params: { batchId },
  query: { ...spelt(place.search), ...(place.group === null ? {} : { group: place.group }) },
})
