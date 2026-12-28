import { requestAt, placeOf, type TablePlace } from '@qualy/web-table/place'
import { orderOf, type TableOrder } from '@qualy/table'
import type { ActLogContext } from '@qualy/ui-contract'

// What the page of the trail asks, as its address says it. Read by the page as
// it is open and by the server drawing it, which must ask the same.

/** as many rows as a page of a table holds */
export const ROWS = 50
/** the view that shows who came in rather than what was done */
export const SIGN_INS = 'sign-ins'

export interface TrailPlace {
  /** empty for everything that was done, `SIGN_INS`, or one part of the product */
  readonly view: string
  /** the days that are looked at, both included; empty for all of them */
  readonly from: string
  readonly to: string
  /** the act that is open beside the list */
  readonly act: string
  readonly table: TablePlace
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

export const trailPlaceOf = (read: (key: string) => string): TrailPlace => {
  const [from, to] = [read('from'), read('to')]
  const days = DAY.test(from) && DAY.test(to) && from <= to
  return {
    view: read('view'),
    from: days ? from : '',
    to: days ? to : '',
    act: read('act'),
    table: placeOf(read),
  }
}

/** a page of a table over those days */
const rowsRead = ({ from, to, table }: TrailPlace, zone: string) => {
  // people stand in units, acts do not
  const { page, limit, search, filter, sort } = {
    search: undefined,
    filter: undefined,
    sort: undefined,
    ...requestAt({ ...table, unitId: null }, ROWS),
  }
  return {
    zone,
    ...(from === '' ? {} : { from, to }),
    page,
    limit,
    ...(search === undefined ? {} : { search }),
    ...(filter === undefined ? {} : { filter }),
    ...(sort === undefined ? {} : { sort }),
  }
}

/** the acts of a view, or whatever a page about something else asks of its own record */
export const actsRead = (place: TrailPlace, zone: string) => ({
  query: { ...rowsRead(place, zone), ...(place.view === '' ? {} : { area: place.view }) },
})

export const signInsRead = (place: TrailPlace, zone: string) => ({ query: rowsRead(place, zone) })

export const summaryRead = (view: string, zone: string) => ({
  query: { zone, ...(view === '' || view === SIGN_INS ? {} : { area: view }) },
})

export const actRead = (eventId: string, zone: string) => ({
  params: { eventId },
  query: { zone },
})

const LATEST: TableOrder = { column: 'at', down: true }
const ANY = { has: () => true } as unknown as ReadonlySet<string>
export const orderAt = ({ sort }: TablePlace): TableOrder =>
  sort === null ? LATEST : orderOf(`${sort.down ? '-' : ''}${sort.column}`, ANY, LATEST)

/** the acts some other page has asked for, as that says which */
export const logRead = (of: ActLogContext, zone: string, page = 1) => ({
  query: {
    zone,
    ...('kinds' in of
      ? { kinds: of.kinds.join(',') }
      : 'by' in of
        ? { actorId: of.by }
        : { targetKind: of.kind, targetId: of.id }),
    page: String(page),
  },
})
