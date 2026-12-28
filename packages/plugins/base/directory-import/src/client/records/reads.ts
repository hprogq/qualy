// What the record of imports asks, spelled once for the server that draws what is
// told of it and the browser that goes on with that.

/** as many as a page of it holds */
export const ROWS = 20

export const recordsRead = (page: number) => ({
  query: { page: String(page), limit: String(ROWS) },
})
