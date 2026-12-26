'use client'
import { startTransition, useEffect, useState, type ReactNode } from 'react'

// A page on its way into frames that stand, behind its outline
// (@qualy/web-rsc/first-screen).
//
// A Suspense boundary would do the same and keep the reader waiting for it:
// React holds what a boundary was waiting for back until 300 ms after its
// fallback was shown, so that several of them do not flicker in one after
// another. There is one here, and the page it waits for is usually there in
// less. So the outline stands until the page has landed, and the page is
// drawn beside it, out of sight, and takes its place as soon as it is whole.

/** what has landed, by what it came as: a page gone back to is there at once */
const landed = new WeakMap<object, { readonly page: ReactNode }>()

type Held =
  | { readonly page: ReactNode; readonly failed?: undefined }
  | { readonly failed: unknown }
  | null

export function ComingPage({
  outline,
  page,
}: {
  outline: ReactNode
  /** the page, from the server that is still drawing it */
  page: Promise<ReactNode>
}) {
  const [held, setHeld] = useState<Held>(() => landed.get(page) ?? null)
  useEffect(() => {
    if (landed.has(page)) return
    let stands = true
    // what crossed from the server is a thenable, not a promise
    Promise.resolve(page).then(
      (whole) => {
        const here = { page: whole }
        landed.set(page, here)
        if (stands) startTransition(() => setHeld(here))
      },
      (failed: unknown) => {
        if (stands) setHeld({ failed })
      },
    )
    return () => {
      stands = false
    }
  }, [page])
  if (held === null) return outline
  // the page's own place for what goes wrong is around this
  if (!('page' in held)) throw held.failed
  return held.page
}
