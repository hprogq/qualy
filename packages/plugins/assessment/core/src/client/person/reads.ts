// What is kept of one person across the rounds the reader may look into, asked
// a page at a time.

export const RECORDS = 20

export const personRecordsRead = (userId: string, page: number, limit = RECORDS) => ({
  params: { userId },
  query: { page: String(page), limit: String(limit) },
})
