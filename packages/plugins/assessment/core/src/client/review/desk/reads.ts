import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { REVIEW_ACTS, type ReviewAct } from '../../../review/act-kinds.ts'
import { placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'

// What the page of a reviewer's work reads, and with what.
//
// One module for the page and for the server that reads its first screen on
// its behalf (ReviewInboxPage.server.tsx): the inputs are part of each read's
// cache key, so the address is read the same way on both sides, and what a
// server read is what the page finds.

/** what waits for the reader, what they wait for, and what they have done */
export type DeskView = 'waiting' | 'asked' | 'done'

/** how far back the record of acts goes */
export const SPANS = ['today', 'three'] as const
export type Span = (typeof SPANS)[number]

export interface DeskPlace {
  readonly view: DeskView
  /** the question whose claims are listed, whose own fields are then columns */
  readonly itemId: string | null
  readonly table: TablePlace
  readonly acts: {
    readonly act: ReviewAct | null
    readonly itemId: string | null
    readonly span: Span | null
  }
}

const isId = Schema.is(uuidInput)
const idOr = (said: string): string | null => (isId(said) ? said : null)

/** the place an address names; what it cannot mean is left out of it */
export const deskPlaceOf = (read: (key: string) => string | null | undefined): DeskPlace => {
  const said = (key: string) => read(key) ?? ''
  const view = said('view')
  const act = said('act')
  const span = said('when')
  return {
    view: view === 'asked' || view === 'done' ? view : 'waiting',
    itemId: idOr(said('item')),
    table: placeOf(read),
    acts: {
      act: REVIEW_ACTS.find((one) => one === act) ?? null,
      itemId: idOr(said('about')),
      span: SPANS.find((one) => one === span) ?? null,
    },
  }
}

export const ROWS = 50
export const ACTS = 40

export const queueRead = (batchId: string, { itemId, table }: DeskPlace) => ({
  params: { batchId },
  query: { ...requestAt(table, ROWS), ...(itemId === null ? {} : { itemId }) },
})

export const askedRead = (batchId: string, { table }: DeskPlace) => ({
  params: { batchId },
  query: {
    page: String(table.page),
    limit: String(ROWS),
    ...(table.search.trim() === '' ? {} : { search: table.search.trim() }),
  },
})

/** the acts of a place; `since` is the instant its span begins at */
export const actsRead = (batchId: string, { acts, table }: DeskPlace, since: number | null) => ({
  params: { batchId },
  query: {
    limit: String(ACTS),
    ...(acts.act === null ? {} : { act: acts.act }),
    ...(acts.itemId === null ? {} : { itemId: acts.itemId }),
    ...(since === null ? {} : { since: new Date(since).toISOString() }),
    ...(table.search.trim() === '' ? {} : { search: table.search.trim() }),
  },
})
