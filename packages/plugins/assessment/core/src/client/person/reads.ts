// What is kept of one person across the rounds the reader may look into, asked
// a page at a time.

export const RECORDS = 20
/** as many of the latest as are told beside something else */
export const LATEST = 3

export const personRecordsRead = (userId: string, page: number, limit = RECORDS) => ({
  params: { userId },
  query: { page: String(page), limit: String(limit) },
})

/** the address parameter the reader's own list keeps its page in */
export const OWN_PAGE = 'page'

/** the reader's own, without anybody to name */
export const ownRoundsRead = (page: number, limit = RECORDS) => ({
  query: { page: String(page), limit: String(limit) },
})
