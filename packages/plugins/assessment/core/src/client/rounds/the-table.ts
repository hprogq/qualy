import { lazy } from 'react'
import type { RoundsList } from './RoundsList.tsx'

// The table of all the rounds, for those who have chosen it. Most have not,
// and a page of theirs does not come with it: it is fetched once it may be
// asked for. A page that opens with it has it from the server.

export type TableOfRounds = typeof RoundsList

let here: TableOfRounds | undefined

/** has it here for whoever is about to ask for it */
export const fetchTable = (): Promise<{ readonly default: TableOfRounds }> =>
  import('./RoundsList.tsx').then(({ RoundsList: table }) => {
    here = table
    return { default: table }
  })

const Later = lazy(fetchTable)

/** the table itself, or what fetches it where it is not here yet */
export const theTable = (): TableOfRounds | typeof Later => here ?? Later

/** goes over to it once it is here: until then the page stays as it is, and is not empty for a moment */
export const withTable = (go: () => void): void => {
  if (here === undefined) void fetchTable().then(go, go)
  else go()
}
