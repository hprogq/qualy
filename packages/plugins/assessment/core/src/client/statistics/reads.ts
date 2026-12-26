import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import type { Quota } from '../../statistics/figures.ts'

// What the page of a round's statistics reads, and with what.
//
// One module for the page and for the server that reads its first screen on
// its behalf (StatisticsPage.server.tsx): the inputs are part of each read's
// cache key, so the address is read the same way on both sides, and what a
// server read is what the page finds.

export const STATISTICS_TABS = ['scores', 'items', 'reviews'] as const
export type StatisticsTab = (typeof STATISTICS_TABS)[number]

export interface StatisticsPlace {
  readonly tab: StatisticsTab
  /** the copy of the round it is read of; null for the round as it stands */
  readonly source: string | null
  /** the units whose people it is of; everybody where none is named */
  readonly unitIds: readonly string[]
  /** how many get a place */
  readonly quota: Quota
  /** how far from the line somebody is close to it, in hundredths */
  readonly within: number
}

export const FIRST_QUOTA: Quota = { by: 'share', share: 20 }
export const FIRST_WITHIN = 50
/** as many units as one address names */
export const UNITS_MOST = 100

const isId = Schema.is(uuidInput)

/** a share in per cent to one place, or a whole number of places */
const quotaSaid = (said: string): Quota => {
  const share = /^(\d{1,3}(?:\.\d)?)%$/.exec(said)
  if (share !== null && Number(share[1]) > 0 && Number(share[1]) <= 100)
    return { by: 'share', share: Number(share[1]) }
  return /^[1-9]\d{0,6}$/.test(said) ? { by: 'places', places: Number(said) } : FIRST_QUOTA
}
export const quotaWord = (quota: Quota): string =>
  quota.by === 'share' ? `${String(quota.share)}%` : String(quota.places)

const withinSaid = (said: string): number =>
  /^\d{1,4}(?:\.\d{1,2})?$/.test(said) ? Math.round(Number(said) * 100) : FIRST_WITHIN

/** the place an address names; what it cannot mean is as if it were not there */
export const statisticsPlaceOf = (
  read: (key: string) => string | null | undefined,
): StatisticsPlace => {
  const said = (key: string) => read(key) ?? ''
  const source = said('of')
  return {
    tab: STATISTICS_TABS.find((tab) => tab === said('tab')) ?? 'scores',
    source: isId(source) ? source : null,
    unitIds: [...new Set(said('units').split(',').filter(isId))].slice(0, UNITS_MOST),
    quota: quotaSaid(said('top')),
    within: withinSaid(said('near')),
  }
}

type Whose = Pick<StatisticsPlace, 'source' | 'unitIds'>

const whoseOf = ({ unitIds }: Pick<Whose, 'unitIds'>) => (unitIds.length === 0 ? {} : { unitIds })
const askedOf = ({ source, ...whose }: Whose) => ({
  ...(source === null ? {} : { source }),
  ...whoseOf(whose),
})
export const quotaOf = (quota: Quota) =>
  quota.by === 'share' ? { share: String(quota.share) } : { places: String(quota.places) }

export const frameRead = (batchId: string, { source }: Pick<Whose, 'source'>) => ({
  params: { batchId },
  query: source === null ? {} : { source },
})

export const spreadRead = (batchId: string, whose: Whose) => ({
  params: { batchId },
  query: askedOf(whose),
})

/** the groups, and the questions */
export const quotaRead = (batchId: string, place: Whose & Pick<StatisticsPlace, 'quota'>) => ({
  params: { batchId },
  query: { ...askedOf(place), ...quotaOf(place.quota) },
})

/** how many units stand on the page before the others are asked for */
export const UNIT_ROWS = 40

export interface UnitsPlace {
  readonly level: string | null
  readonly order: 'median' | 'share' | 'name'
  readonly page: number
  /** as many as a page of them holds */
  readonly rows: number
}
export const FIRST_UNITS: UnitsPlace = { level: null, order: 'median', page: 1, rows: UNIT_ROWS }

export const unitsRead = (
  batchId: string,
  place: Whose & Pick<StatisticsPlace, 'quota'>,
  { level, order, page, rows }: UnitsPlace,
) => ({
  params: { batchId },
  query: {
    ...askedOf(place),
    ...quotaOf(place.quota),
    ...(level === null ? {} : { level }),
    order,
    page: String(page),
    limit: String(rows),
  },
})

export const reviewsRead = (batchId: string, whose: Pick<Whose, 'unitIds'>) => ({
  params: { batchId },
  query: whoseOf(whose),
})

export const reviewersRead = (
  batchId: string,
  whose: Pick<Whose, 'unitIds'>,
  step: string | null,
) => ({
  params: { batchId },
  query: { ...whoseOf(whose), ...(step === null ? {} : { step }) },
})
