import { useSyncExternalStore } from 'react'

// How the page of rounds was last looked at: one round in front of the
// others, or all of them as a table.
//
// Kept by the browser and said with every request, as the width of its window
// and the appearance it was told to use are, so that the page comes the way
// its reader left it from the first frame (docs/adr/0012-rsc-data-mode.md).
// One of two words, about nobody.

export type RoundsView = 'front' | 'list'

const COOKIE = 'qualy-rounds'

/** what a request says, or a page's own cookies; anything else is the first of the two */
export const viewSaid = (cookies: string | undefined): RoundsView =>
  (cookies ?? '').split(/;\s*/).includes(`${COOKIE}=list`) ? 'list' : 'front'

// what was chosen on this page counts on it even where a browser keeps nothing
let chosen: RoundsView | undefined
const heard = new Set<() => void>()

export const chooseView = (view: RoundsView): void => {
  chosen = view
  document.cookie = `${COOKIE}=${view}; Path=/; Max-Age=31536000; SameSite=Lax`
  for (const tell of heard) tell()
}

const subscribe = (tell: () => void) => {
  heard.add(tell)
  return () => {
    heard.delete(tell)
  }
}

/** `drawn` is how a server drew the page, which its first frame in the browser is as well */
export const useRoundsView = (drawn: RoundsView): RoundsView =>
  useSyncExternalStore(
    subscribe,
    () => chosen ?? viewSaid(document.cookie),
    () => drawn,
  )
