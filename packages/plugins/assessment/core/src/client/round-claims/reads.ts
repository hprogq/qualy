import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { EVERY_FIELD } from '../../claims-table/columns.ts'
import { FINDING_KINDS } from '../../round-claims/finding-kinds.ts'
import { PAGE_ROWS, placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'

// What the page of a round's claims reads, and with what.
//
// One module for the page and for the server that reads its first screen on
// its behalf (RoundClaimsPage.server.tsx): the inputs are part of each read's
// cache key, so the address is read the same way on both sides, and what a
// server read is what the page finds.

/** the claims themselves, or what reviewers did with them */
export type ClaimsView = 'claims' | 'acts'

/** what one question's claims are read as: one by one, all together, or against each other */
export const CLAIM_TABS = ['records', 'fields', 'checks'] as const
export type ClaimTab = (typeof CLAIM_TABS)[number]

/** what there is to check: what can be noted as looked at, and what was changed */
export const CHECK_KINDS = [...FINDING_KINDS, 'moved'] as const
export type CheckKind = (typeof CHECK_KINDS)[number]

/** how far back the record of acts goes, and how many days before today each begins */
export const ACT_SPANS = ['today', 'three', 'week'] as const
export type ActSpan = (typeof ACT_SPANS)[number]
export const SPAN_BACK: Readonly<Record<ActSpan, number>> = { today: 0, three: 2, week: 6 }

/** the pages this one is reached from with a way back */
export const CAME_FROM = ['roster', 'statistics', 'items'] as const
export type CameFrom = (typeof CAME_FROM)[number]

/** what an address calls the claims on all of the questions, where one has to be called something */
export const EVERYTHING = 'all'

export interface ClaimsPlace {
  readonly view: ClaimsView
  /** a list was opened: where there is no room for both, it stands in place of the contents */
  readonly opened: boolean
  /** the question whose claims are read; null for those on all of them */
  readonly itemId: string | null
  readonly tab: ClaimTab
  /** only these participants', whichever question is open */
  readonly people: readonly string[]
  readonly table: TablePlace
  /** what the figures of a field are of: what it was determined as, or only what was filed */
  readonly basis: 'determined' | 'filed'
  /** the kind of finding that is open; null until somebody opens one */
  readonly check: CheckKind | null
  readonly by: readonly string[] | null
  readonly on: string | null
  /** how many findings of a kind are listed; null for as many as there are at first */
  readonly groups: number | null
  readonly span: ActSpan | null
  /** the claim that is open over the page */
  readonly claimId: string | null
}

const isId = Schema.is(uuidInput)
const idOr = (said: string): string | null => (isId(said) ? said : null)

/** the most people looked at together, as the api takes them */
export const PEOPLE_MOST = 50
/** the most fields claims are laid together by */
const BY_MOST = 20

/** the place an address names; what it cannot mean is left out of it */
export const claimsPlaceOf = (read: (key: string) => string | null | undefined): ClaimsPlace => {
  const said = (key: string) => read(key) ?? ''
  const among = <Word extends string>(words: readonly Word[], key: string): Word | null =>
    words.find((one) => one === said(key)) ?? null
  const groups = Number(said('groups'))
  return {
    view: said('view') === 'acts' ? 'acts' : 'claims',
    opened: said('view') === 'acts' || said('item') !== '',
    itemId: idOr(said('item')),
    tab: among(CLAIM_TABS, 'tab') ?? 'records',
    people: [...new Set(said('who').split(',').filter(isId))].slice(0, PEOPLE_MOST),
    table: placeOf(read),
    basis: said('basis') === 'filed' ? 'filed' : 'determined',
    check: among(CHECK_KINDS, 'check'),
    by: said('by') === '' ? null : said('by').split(',').slice(0, BY_MOST),
    on: said('on') === '' ? null : said('on').slice(0, 128),
    groups: Number.isInteger(groups) && groups > 0 ? groups : null,
    span: among(ACT_SPANS, 'when'),
    claimId: idOr(said('claim')),
  }
}

export const CLAIM_ROWS = PAGE_ROWS

const whose = (people: readonly string[]) => (people.length === 0 ? {} : { people })

export const contentsRead = (batchId: string, { people }: Pick<ClaimsPlace, 'people'>) => ({
  params: { batchId },
  query: whose(people),
})

export const claimsRead = (batchId: string, { itemId, people, table }: ClaimsPlace) => ({
  params: { batchId },
  query: {
    ...requestAt(table, CLAIM_ROWS),
    ...whose(people),
    ...(itemId === null ? {} : { itemId }),
    ...(table.fields === null ? {} : { columns: table.fields.join(',') }),
  },
})

/** every field of a question at once: what each holds, and no claim by itself */
export const fieldsRead = (
  batchId: string,
  itemId: string,
  { people, table, basis }: Pick<ClaimsPlace, 'people' | 'table' | 'basis'>,
) => {
  const { page: _, sort: __, ...asked } = requestAt(table, 1)
  return {
    params: { batchId },
    query: {
      ...asked,
      ...whose(people),
      itemId,
      columns: EVERY_FIELD,
      ...(basis === 'filed' ? { basis } : {}),
    },
  }
}

/** the acts of a place; `since` is the instant its span begins at */
export const roundActsRead = (
  batchId: string,
  { people, table }: ClaimsPlace,
  since: number | null,
) => ({
  params: { batchId },
  query: {
    ...requestAt(table, CLAIM_ROWS),
    ...whose(people),
    ...(since === null ? {} : { since: new Date(since).toISOString() }),
  },
})

export const questionFindingsRead = (
  batchId: string,
  itemId: string,
  { people, by, on, groups }: Pick<ClaimsPlace, 'people' | 'by' | 'on' | 'groups'>,
) => ({
  params: { batchId, itemId },
  query: {
    ...whose(people),
    ...(by === null ? {} : { by: by.join(',') }),
    ...(on === null ? {} : { on }),
    ...(groups === null ? {} : { limit: String(groups) }),
  },
})
