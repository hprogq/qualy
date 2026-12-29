// What the page of a dictionary asks, as its address says it. Read by the page
// as it is open and by the server drawing it, which must ask the same.

export const PAGE = 50

export const dictionaryRead = (dictionaryId: string) => ({ params: { dictionaryId } })

/** a list from one of its rows on: the edition that is named, or the one the reader works with */
export const sheetRead = (dictionaryId: string, edition: string | null, from = 0) => ({
  params: { dictionaryId },
  query: {
    ...(edition === null ? {} : { edition }),
    ...(from === 0 ? {} : { from: String(from) }),
  },
})

export const comparisonRead = (
  dictionaryId: string,
  { from, to, page }: { readonly from: string; readonly to: string; readonly page: number },
) => ({
  params: { dictionaryId },
  query: { from, to, page: String(page), limit: String(PAGE) },
})
