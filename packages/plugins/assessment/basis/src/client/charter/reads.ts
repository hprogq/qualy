// What the page of one charter asks, read the same by the page as it is open
// and by the server drawing it.

export const charterRead = (charterId: string) => ({ params: { charterId } })

export const contentRead = (charterId: string, editionId: string) => ({
  params: { charterId, editionId },
})

export const pagesRead = (charterId: string, editionId: string) => ({
  params: { charterId, editionId },
  query: {},
})

export const comparisonRead = (charterId: string, from: string, to: string) => ({
  params: { charterId },
  query: { from, to },
})
