import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { PAGE_ROWS, placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'

// What the page of what the office records reads, and with what.
//
// One module for the page and for the server that reads its first screen on
// its behalf (OfficePage.server.tsx): the inputs are part of each read's cache
// key, so the address is read the same way on both sides, and what a server
// read is what the page finds.

/** the records themselves, or each time the office did something */
export type OfficeView = 'records' | 'acts'

/** what one question is read as: its records, who has none yet, what was taken back */
export const OFFICE_TABS = ['records', 'open', 'revoked'] as const
export type OfficeTab = (typeof OFFICE_TABS)[number]

/** what an address calls the records on all of the questions, where one has to be called something */
export const EVERYTHING = 'all'

/** an act that recorded something, as a list is narrowed to what it did */
export type ActKey = `${'record' | 'import'}:${string}`

export interface OfficePlace {
  readonly view: OfficeView
  /** a list was opened: where there is no room for both, it stands in place of the contents */
  readonly opened: boolean
  /** the question whose records are read; null for those on all of them */
  readonly itemId: string | null
  readonly tab: OfficeTab
  readonly table: TablePlace
  /** only what one act recorded */
  readonly act: ActKey | null
  /** the act that is told in full, in the record of them */
  readonly actId: string | null
  /** the record that is open over the page */
  readonly recordId: string | null
}

const isId = Schema.is(uuidInput)
const idOr = (said: string): string | null => (isId(said) ? said : null)
const ACT = /^(record|import):([0-9a-f-]{36})$/

/** the place an address names; what it cannot mean is left out of it */
export const officePlaceOf = (read: (key: string) => string | null | undefined): OfficePlace => {
  const said = (key: string) => read(key) ?? ''
  const itemId = idOr(said('item'))
  const tab = OFFICE_TABS.find((one) => one === said('tab')) ?? 'records'
  const [, by, id] = ACT.exec(said('act')) ?? []
  return {
    view: said('view') === 'acts' ? 'acts' : 'records',
    opened: said('view') === 'acts' || said('item') !== '',
    itemId,
    // nobody is missing from all of the questions together
    tab: tab === 'open' && itemId === null ? 'records' : tab,
    table: placeOf(read),
    act: isId(id) && (by === 'record' || by === 'import') ? `${by}:${id}` : null,
    actId: idOr(said('did')),
    recordId: idOr(said('record')),
  }
}

export const OFFICE_ROWS = PAGE_ROWS

const words = ({ search }: TablePlace) => (search.trim() === '' ? {} : { search: search.trim() })
const unit = ({ unitId }: TablePlace) => (unitId === null ? {} : { unitId })

export const countsRead = (batchId: string, { itemId, table }: OfficePlace) => ({
  params: { batchId },
  query: { ...(itemId === null ? {} : { itemId }), ...unit(table), ...words(table) },
})

export const recordsRead = (batchId: string, { itemId, table, act }: OfficePlace) => ({
  params: { batchId },
  query: {
    ...requestAt(table, OFFICE_ROWS),
    ...(itemId === null ? {} : { itemId }),
    ...(act === null ? {} : { act }),
    ...(table.fields === null ? {} : { columns: table.fields.join(',') }),
  },
})

const paged = ({ page }: TablePlace) => ({ page: String(page), limit: String(OFFICE_ROWS) })

export const unrecordedRead = (batchId: string, itemId: string, { table }: OfficePlace) => ({
  params: { batchId, itemId },
  query: { ...paged(table), ...unit(table), ...words(table) },
})

export const revokedRead = (batchId: string, { itemId, table }: OfficePlace) => ({
  params: { batchId },
  query: {
    ...paged(table),
    ...(itemId === null ? {} : { itemId }),
    ...unit(table),
    ...words(table),
  },
})

export const officeActsRead = (batchId: string, { table }: OfficePlace) => ({
  params: { batchId },
  query: words(table),
})
