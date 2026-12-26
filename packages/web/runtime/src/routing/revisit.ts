'use client'
import type { ClientLoaderFunctionArgs } from 'react-router'
import { pageAt } from './placed-pages.ts'

// Coming back to a page (docs/adr/0012-rsc-data-mode.md).
//
// A page somebody left a moment ago is still here: what the server drew of
// it, and every answer it read. So it is shown at once, from those, and its
// own reads bring it up to date as they do for any page that opens on an
// answer already held. Asked of the server again, going back and forth
// between two pages cost as much each time as opening them.
//
// Only for as long as the answers are certain to be held: a query nobody
// watches is let go of after five minutes, and a page without its answers
// is better drawn by the server, whole, than put together here.

const HELD_MS = 4 * 60_000

/** the last address each page stood at, and until when */
const stood = new Map<string, { readonly pathname: string; readonly until: number }>()

/** whether the page of an address is still here, for the reader to come back to */
export const stillHere = (pathname: string): boolean => {
  const next = pageAt(pathname)
  const kept = next === undefined ? undefined : stood.get(next.page.path)
  return kept?.pathname === pathname && Date.now() - kept.until < HELD_MS
}

/**
 * A page's loader in the browser: nothing for a page that is still here, the
 * server otherwise. The router asks it for a page being opened; never for
 * the page a document came with.
 */
export const revisiting = async ({ request, serverLoader }: ClientLoaderFunctionArgs) => {
  const here = window.location.pathname
  const left = pageAt(here)
  if (left !== undefined) stood.set(left.page.path, { pathname: here, until: Date.now() })
  const { pathname } = new URL(request.url)
  // asked for the page that is open, it is asked to be drawn again
  if (pathname !== here && stillHere(pathname)) return null
  await serverLoader()
  return null
}
