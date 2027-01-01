// What the page asks, in the same words by the page and by the server that
// draws it, so its first screen is there before any script.

const CHANGES = '20'

export const changesRead = (cursor?: string) => ({
  query: { limit: CHANGES, ...(cursor === undefined ? {} : { cursor }) },
})

export const exemptedRead = changesRead

/** use is counted by the days of whoever reads it */
export const zoned = (zone: string) => ({ query: { zone } })
