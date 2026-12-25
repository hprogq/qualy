// What the round's front page reads, and with what (BatchOverviewPage.tsx).
//
// One module for the page and for the server that reads first on its behalf
// (BatchOverviewPage.server.tsx): the inputs are part of each read's cache
// key, so an answer read for an input the page would not have asked with is
// an answer the page never finds, and asks for again.

/**
 * How long the first screen's reads are taken as they are. What changes
 * them while the page is open is told by the batch's live channel, which
 * marks them stale; the clock is for a page that missed it.
 */
export const OVERVIEW_FRESH_MS = 30_000

/** a few lines of each story, and the way to the rest */
const NEWS = '6'
const JUDGED = '5'

export const overviewReads = (batchId: string) => {
  const params = { batchId }
  return {
    timeline: { params },
    overview: { params },
    result: { params },
    /** what became of the reader's claims, the latest of each */
    news: {
      params,
      query: { perspective: 'participant', about: 'result', latest: 'claim', limit: NEWS },
    },
    /** what the reader decided about other people's */
    judged: { params, query: { perspective: 'reviewer', about: 'own', limit: JUDGED } },
  } as const
}
