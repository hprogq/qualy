import { matchRoutes } from 'react-router'
import { BLANK_SHELL } from '@qualy/ui-contract'
import type { Manifest } from '@qualy/web-runtime'

/**
 * Where a new document is sent before it is anything else: the page with
 * something to ask of its reader, told where they were going. Nothing where
 * nobody asks anything.
 *
 * A page without the application around it - signing in, a link out of a
 * mail, the page that asks itself - is one act, done and left again: it is
 * let be, and the next document asks.
 */
export const firstPageHref = (
  manifest: Pick<Manifest, 'first' | 'pages'>,
  url: Pick<URL, 'pathname' | 'search'>,
): string | undefined => {
  if (manifest.first === undefined) return undefined
  const first = manifest.pages.find(({ id }) => id === manifest.first)
  const asked = matchRoutes(
    manifest.pages.map((page) => ({ path: page.path, handle: page })),
    url.pathname,
  )?.at(-1)?.route.handle
  if (first === undefined || asked?.layout === BLANK_SHELL) return undefined
  const next = `${url.pathname}${url.search}`
  return next === '/' ? first.path : `${first.path}?${new URLSearchParams({ next }).toString()}`
}
