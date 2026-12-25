// What the pages read first, as the server reads it for them: one spelling of
// each request, so an answer handed over is found under the key it is asked
// by (docs/adr/0012-rsc-data-mode.md).

export const PEOPLE_PAGE = 50

/** the ones a participant can read or is told of */
export const mineRead = (batchId: string) => ({ params: { batchId } })

/** one of them, as the reader or as somebody whoever publishes stands in for */
export const shownRead = (publicationId: string, as: string | null) => ({
  params: { publicationId },
  query: as === null ? {} : { as },
})

/** the publications of a round, for whoever administers it */
export const listRead = (batchId: string, page: number) => ({
  params: { batchId },
  query: { page: String(page), limit: '20' },
})

/** the ones that open and close with a stage, for wherever the stages are arranged */
export const followingRead = (batchId: string) => ({ params: { batchId } })

export const detailRead = (publicationId: string) => ({ params: { publicationId } })

/** which one a participant opens on: the one on show, or else the last there was */
export const openingOf = <P extends { readonly id: string; readonly state: string }>(
  publications: readonly P[],
  chosen: string,
): P | undefined =>
  publications.find(({ id, state }) => id === chosen && state !== 'scheduled') ??
  publications.find(({ state }) => state === 'open') ??
  publications.find(({ state }) => state === 'ended')
