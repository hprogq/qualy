import { matchRoutes } from 'react-router'
import type { Manifest } from '../runtime-context.tsx'

// Which page an address opens and which frames it stands in, for what the
// router asks outside of any render: whether to draw the frames again, and
// whether a page that was here before is asked for at all. The manifest the
// document was drawn with is the one answer to both, so it is kept here as
// the runtime takes it over - in a browser only: a server draws for many
// readers at once, and asks its own request.

type Page = Manifest['pages'][number]

let placed: Manifest | undefined

/** the manifest the open document stands on */
export const placePages = (manifest: Manifest): void => {
  if (typeof window === 'undefined' || manifest === placed) return
  placed = manifest
  found.clear()
}

/** the addresses asked about lately: one step of a reader asks about two of them several times */
const found = new Map<string, PlacedPage | undefined>()
const REMEMBERED = 20

export interface PlacedPage {
  readonly page: Page
  readonly params: Readonly<Record<string, string | undefined>>
}

/** the page an address opens, or nothing where the reader has none there */
export const pageAt = (pathname: string): PlacedPage | undefined => {
  if (placed === undefined) return undefined
  if (found.has(pathname)) return found.get(pathname)
  const layouts = new Set(placed.layouts.map(({ contract }) => contract))
  const at = matchRoutes(
    placed.pages
      .filter(({ layout }) => layouts.has(layout))
      .map((page) => ({ path: page.path, handle: page })),
    pathname,
  )?.at(-1)
  const here = at === undefined ? undefined : { page: at.route.handle, params: at.params }
  if (found.size >= REMEMBERED) found.delete(found.keys().next().value!)
  found.set(pathname, here)
  return here
}

const named = (path: string): readonly string[] =>
  path.split('/').flatMap((segment) => (segment.startsWith(':') ? [segment.slice(1)] : []))

/**
 * The frames an address stands in: a layout, and what it is around. That is what
 * every page of it names - the round, the person - and one page's own record is
 * not.
 */
export const framesOf = (
  pathname: string,
): { readonly layout: string; readonly around: string } | undefined => {
  const at = pageAt(pathname)
  if (at === undefined) return undefined
  const { layout } = at.page
  const around = (placed?.pages ?? [])
    .filter((page) => page.layout === layout)
    .map(({ path }) => named(path))
    .reduce((shared, names) => shared.filter((name) => names.includes(name)))
  return { layout, around: JSON.stringify(around.map((name) => at.params[name])) }
}

/** whether two addresses stand in the same frames */
export const sameFrames = (from: string, to: string): boolean => {
  const [left, next] = [framesOf(from), framesOf(to)]
  if (left === undefined || next === undefined) return false
  return left.layout === next.layout && left.around === next.around
}
