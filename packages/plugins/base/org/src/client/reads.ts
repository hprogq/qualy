// What both pages of the organization ask for, spelled once for the server
// that draws them and the browser that goes on with them.

/** the whole of it, as far as the reader may see */
export const WHOLE = { query: {} }

/** units taken out of the structure, a page of them */
export const binPage = (page: number) => ({
  query: page === 1 ? {} : { page: String(page) },
})
