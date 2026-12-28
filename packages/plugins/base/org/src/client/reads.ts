import type { ActLogContext } from '@qualy/ui-contract'

// What both pages of the organization ask for, spelled once for the server
// that draws them and the browser that goes on with them.

/** the whole of it, as far as the reader may see */
export const WHOLE = { query: {} }

/** the record of what was done about units */
export const UNITS_LOG = { kinds: ['org.node'] } satisfies ActLogContext

/** units taken out of the structure, a page of them */
export const binPage = (page: number) => ({
  query: page === 1 ? {} : { page: String(page) },
})
