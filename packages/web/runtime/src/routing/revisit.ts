'use client'
import type { ClientLoaderFunctionArgs } from 'react-router'
import { framesOf, pageAt } from './placed-pages.ts'

// Coming back to a page (docs/adr/0012-rsc-data-mode.md).
//
// A page somebody left a moment ago is still here: what the server drew of
// it, and every answer it read. So it is shown at once, from those, and its
// own reads bring it up to date as they do for any page that opens on an
// answer already held. Asked of the server again, going back and forth
// between two pages cost as much each time as opening them.
//
// The same for what stands around it. The library and the reader's own account
// have frames of their own, and going from the one to the other and back had the
// bars and the rail, which were the same as a moment ago, drawn each time by the
// server, with the document around them.
//
// Only for as long as the answers are certain to be held: a query nobody
// watches is let go of after five minutes, and a page without its answers
// is better drawn by the server, whole, than put together here.

const HELD_MS = 4 * 60_000

/** the last address each page stood at, and until when */
const stood = new Map<string, { readonly pathname: string; readonly until: number }>()
/** what each layout was last around, and until when */
const framed = new Map<string, { readonly around: string; readonly until: number }>()

/**
 * The page on screen, which the address of the window does not always name: gone
 * back to a page by the browser's own key, or a swipe, the window has its address
 * before it is here. Taken for the page being left, it was the one that is left
 * nobody remembered, and every step back was drawn by the server again.
 */
let shown: string | undefined

/** said of each page as it comes on screen */
export const pageShown = (pathname: string): void => {
  shown = pathname
}

const onScreen = (): string => shown ?? window.location.pathname

/** the reader goes on from where they are: it is here for a while after this */
const leave = (): void => {
  const here = onScreen()
  const page = pageAt(here)
  const frames = framesOf(here)
  const until = Date.now()
  if (page !== undefined) stood.set(page.page.path, { pathname: here, until })
  if (frames !== undefined) framed.set(frames.layout, { around: frames.around, until })
}

/** whether the frames of an address are still here, for one of their pages to be put in */
export const framesStillHere = (pathname: string): boolean => {
  const next = framesOf(pathname)
  const kept = next === undefined ? undefined : framed.get(next.layout)
  return kept?.around === next?.around && kept !== undefined && Date.now() - kept.until < HELD_MS
}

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
  const here = onScreen()
  leave()
  const { pathname } = new URL(request.url)
  // asked for the page that is open, it is asked to be drawn again
  if (pathname !== here && stillHere(pathname)) return null
  await serverLoader()
  return null
}

/** the same for the frames of a page: the router asks it when they were not around the page before */
export const reframing = async ({ request, serverLoader }: ClientLoaderFunctionArgs) => {
  const { pathname } = new URL(request.url)
  if (pathname !== onScreen() && framesStillHere(pathname)) return null
  await serverLoader()
  return null
}
