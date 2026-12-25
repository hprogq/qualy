import { ORDERS } from '../audience.ts'
import type { PaperPlace } from './paper/place.ts'

// What the pages read first, as the server reads it for them: one spelling of
// each request, so an answer handed over is found under the key it is asked
// by (docs/adr/0012-rsc-data-mode.md).

/** as many people of a list as one page of it holds */
export const PEOPLE_PAGE = 50

/** the ones a participant can read or is told of */
export const mineRead = (batchId: string) => ({ params: { batchId } })

/** one of them, as its reader has it */
export const seenRead = (publicationId: string) => ({ params: { publicationId } })

export const standingRead = (publicationId: string, level: string) => ({
  params: { publicationId },
  query: { level },
})

export const peopleRead = (
  publicationId: string,
  level: string | null,
  place: Pick<PaperPlace, 'q' | 'unit' | 'order' | 'page'>,
) => {
  const order = ORDERS.find((one) => one === place.order)
  return {
    params: { publicationId },
    query: {
      page: String(place.page),
      limit: String(PEOPLE_PAGE),
      ...(level === null ? {} : { level }),
      ...(place.q === '' ? {} : { q: place.q }),
      ...(place.unit === '' ? {} : { unitId: place.unit }),
      ...(order === undefined ? {} : { order }),
    },
  }
}

/** the publications of a round, for whoever administers it: a round has few of them */
export const listRead = (batchId: string) => ({
  params: { batchId },
  query: { page: '1', limit: '100' },
})

/** the ones that open and close with a stage, for wherever the stages are arranged */
export const followingRead = (batchId: string) => ({ params: { batchId } })

export const detailRead = (publicationId: string) => ({ params: { publicationId } })
export const unitsRead = (publicationId: string) => ({ params: { publicationId }, query: {} })
export const resultsRead = (publicationId: string, unitId: string) => ({
  params: { publicationId },
  query: unitId === '' ? {} : { unitId },
})

/** what of the list whoever administers a round asked for */
export const accountsRead = (
  publicationId: string,
  asked: {
    readonly unit: string
    readonly q: string
    readonly sort: 'rank' | 'number' | 'name' | 'change' | 'seen'
    readonly only: 'moved' | 'unseen' | ''
    readonly page: number
  },
) => ({
  params: { publicationId },
  query: {
    page: String(asked.page),
    limit: String(PEOPLE_PAGE),
    sort: asked.sort,
    ...(asked.unit === '' ? {} : { unitId: asked.unit }),
    ...(asked.q === '' ? {} : { q: asked.q }),
    ...(asked.only === '' ? {} : { only: asked.only }),
  },
})

export const checksRead = (publicationId: string) => ({ params: { publicationId } })

/** which one a reader opens on: the one on show, or else the last there was */
export const openingOf = <P extends { readonly id: string; readonly state: string }>(
  publications: readonly P[],
  chosen: string,
): P | undefined =>
  publications.find(({ id, state }) => id === chosen && state !== 'scheduled') ??
  publications.find(({ state }) => state === 'open') ??
  publications.find(({ state }) => state === 'ended')

/** and which one whoever publishes does: what is still to be confirmed, before what is on show */
export const managedOf = <P extends { readonly id: string; readonly state: string }>(
  publications: readonly P[],
  chosen: string,
): P | undefined =>
  publications.find(({ id }) => id === chosen) ??
  publications.find(({ state }) => state === 'draft' || state === 'scheduled') ??
  publications.find(({ state }) => state === 'open') ??
  publications[0]
