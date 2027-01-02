import { startTransition, useEffect, useState, useSyncExternalStore } from 'react'

// Whether this render is the page taking over html a server drew
// (docs/adr/0012-rsc-data-mode.md).
//
// True on the server and while the browser hydrates, and false in every
// component mounted after. For what a server-drawn first frame must not do -
// fade in from nothing what is already on screen, or answer from the reader's
// storage what the server could not know - while the same component mounted
// later, by a navigation, still does.
//
// A component that was taken over hears that it is done in a transition, a
// moment later. The shell and every read of a page ask this, and a store whose
// answer differs from the server's is drawn again at once, without a break:
// each part of the page that had not been taken over was then taken over in
// that same breath, one after another, and the page answered nothing for as
// long as that took.

const nothingToWatch = () => () => {}

export const useHydrating = (): boolean => {
  const [taken] = useState(() => ({ over: false }))
  // asked for the server's answer only while hydrating, and keeps to it
  const first = useSyncExternalStore(
    nothingToWatch,
    () => taken.over,
    () => (taken.over = true),
  )
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (first) startTransition(() => setDone(true))
  }, [first])
  return first && !done
}
