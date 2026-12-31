import { createContext, use, useLayoutEffect, useState } from 'react'

import { useEnters } from '../../hooks/use-enters.ts'

// Whether an outline is on the page at the moment.
//
// Two things turn on it. An outline that takes over from another - of the page
// around it, or of a part that has only just brought its own - is there at
// once, where one that begins the waiting gives the answer a moment to be
// there first. And what takes the place of an outline comes in over it, where
// what was there all along does not come in at all.
//
// The one before is still standing while the one after is being drawn, since
// both are swapped in one step; that is the moment it is asked in.

let standing = 0
/** since when there has been one, without a moment between two of them */
let since = 0

/** counted among them for as long as whatever calls this is on the page */
export const useStands = (): void => {
  useLayoutEffect(() => {
    if (standing === 0) since = performance.now()
    standing += 1
    return () => {
      standing -= 1
    }
  }, [])
}

/** whether the page around has only just been put there (`FreshPage`) */
export const Fresh = createContext<{ readonly current: boolean }>({ current: false })

/** an outline that begins the waiting on a page that is there already */
export const useBegins = (): boolean => {
  const enters = useEnters()
  const fresh = use(Fresh)
  const [begins] = useState(() => enters && standing === 0 && !fresh.current)
  return begins
}

/** what a reader takes in of something that is gone again */
const SEEN_MS = 90

/**
 * Something that takes the place of an outline somebody has seen. One may stand
 * for less than a frame, between a page and what it is about, and to whoever
 * went to the page there was none.
 */
export const useReplaces = (): boolean => {
  const enters = useEnters()
  const [replaces] = useState(() => enters && standing > 0 && performance.now() - since > SEEN_MS)
  return replaces
}

/** something that takes the place of an outline */
export const useArrives = (): boolean => {
  const enters = useEnters()
  const [arrives] = useState(() => enters && standing > 0)
  return arrives
}
