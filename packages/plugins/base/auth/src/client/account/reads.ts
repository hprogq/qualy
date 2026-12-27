// What the pages of the account ask for, the same whether a server reads it
// ahead or the page does.

/** as many of the latest sign-ins as are told beside something else */
export const LATEST = 5

export const signInsRead = (
  page: number,
  limit: number,
  more: {
    readonly outcome?: 'success' | 'failure'
    readonly from?: string
    readonly to?: string
  } = {},
) => ({ query: { ...more, page: String(page), limit: String(limit) } })

export const changesRead = (page: number, limit: number) => ({
  query: { page: String(page), limit: String(limit) },
})

/** the days are the reader's own */
export const signInDaysRead = (zone: string) => ({ query: { zone } })
