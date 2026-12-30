import { pageNumber } from '@qualy/api-kit/schema'
import { type RoundSort, roundOrderOf } from '../../standing/list-order.ts'

// What the page of rounds asks for, and where in it a reader is.
//
// One module for the page and for the server that reads first on its behalf:
// what is asked is part of each answer's name in the cache. Free of React.

export type RoundStatus = 'draft' | 'active' | 'archived'

export const ROUNDS_KEYS = ['q', 'status', 'sort', 'page'] as const

/** where a reader is in all of the rounds, which the address says */
export interface RoundsPlace {
  readonly q: string
  readonly status: RoundStatus | null
  readonly order: { readonly column: RoundSort; readonly down: boolean }
  readonly page: number
  /** the address asks for something only the table has */
  readonly listed: boolean
}

export const roundsPlaceOf = (
  said: (key: (typeof ROUNDS_KEYS)[number]) => string | null | undefined,
): RoundsPlace => {
  const [q, status, sort, page] = ROUNDS_KEYS.map((key) => said(key) ?? '')
  const kind = status === 'draft' || status === 'active' || status === 'archived' ? status : null
  return {
    // as much of it as the server takes
    q: q!.trim().slice(0, 100),
    status: kind,
    order: roundOrderOf(sort),
    page: pageNumber(page),
    listed: kind !== null || sort !== '' || page !== '',
  }
}

/** an order as an address and a request write it; the usual one is not written */
export const orderText = ({ column, down }: RoundsPlace['order']): string =>
  column === 'deadline' && !down ? '' : `${down ? '-' : ''}${column}`

const words = (q: string) => (q === '' ? {} : { q })

/** the first page of the rounds, or what is found of them */
export const frontRead = (q: string) => ({ query: words(q) })

export const endedRead = (q: string, cursor: string) => ({ query: { ...words(q), cursor } })

export const listRead = ({ q, status, order, page }: RoundsPlace) => {
  const sort = orderText(order)
  return {
    query: {
      ...words(q),
      ...(status === null ? {} : { status }),
      ...(sort === '' ? {} : { sort }),
      ...(page === 1 ? {} : { page: String(page) }),
    },
  }
}

/** while the page is open it asks again so often: what waits in a round changes with others' work */
export const AGAIN_MS = 60_000
