// One page of the change records, asked for in the same words by the page and
// by the server that draws it, so the first one is there before any script.

const SIZE = '10'

export const changesRead = (cursor?: string) => ({
  query: { limit: SIZE, ...(cursor === undefined ? {} : { cursor }) },
})
