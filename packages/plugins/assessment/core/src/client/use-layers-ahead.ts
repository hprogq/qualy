import { useEffect, useState } from 'react'
import { useLingering } from '@qualy/ui/use-lingering'

/** how long a page stands before what opens over it is fetched */
const SETTLED_MS = 800

/**
 * Fetches what opens over a page once the page stands, while nobody waits for it.
 *
 * True from when the drawer among it may be put into the page, closed: once its code
 * is here, or it is opened. Put there from the start, the page was drawn with it: it
 * waited for its turn with the drawer's, and with the network gone at that moment it
 * could not go on for want of a drawer that nobody had opened.
 */
export const useLayersAhead = (
  stands: boolean,
  /** asks for all of it, and is settled with the drawer's own code */
  fetchThem: () => Promise<unknown>,
  opened: boolean,
): boolean => {
  const [here, setHere] = useState(false)
  // one that was opened stays until it has gone away again, and after
  const reached = useLingering(opened ? true : null) !== null
  useEffect(() => {
    if (!stands) return
    let wanted = true
    const come = () => {
      if (wanted) setHere(true)
    }
    const later = setTimeout(() => void fetchThem().then(come, () => {}), SETTLED_MS)
    return () => {
      wanted = false
      clearTimeout(later)
    }
  }, [stands, fetchThem])
  return here || reached
}
