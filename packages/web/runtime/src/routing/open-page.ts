import { matchRoutes } from 'react-router'
import type { OpenPlace, PageEntry } from './pages.ts'

// Which page an address opens and what it names, as the declarations of the
// pages say it. The browser asks it of the address it stands at, and a server
// of the one it draws a document for; both get the same answer.

/** the thing the open page is about, as its declaration and the address say it */
export interface OpenObject extends OpenPlace {
  /** what it is kept in, where its page is one of that */
  readonly within?: OpenPlace | undefined
}

/** a page as somebody has it open: which one, and what its address was filled in with */
export interface OpenPage {
  readonly id: string
  readonly params: Readonly<Record<string, string>>
  readonly object?: OpenObject | undefined
  readonly within?: OpenPlace | undefined
  /** which of its parts is asked for, where it has parts and one is */
  readonly view?: string | undefined
}

const placed = (
  place: { readonly type: string; readonly param: string } | undefined,
  values: Readonly<Record<string, string>>,
): OpenPlace | undefined => {
  const id = place && values[place.param]
  return place && id ? { type: place.type, id } : undefined
}

export const openPageAt = (
  pages: readonly PageEntry[],
  { pathname, search }: { readonly pathname: string; readonly search: string },
): OpenPage | undefined => {
  // the page the router opens for it, never a neighbour whose parameter
  // would take the same words
  const at = matchRoutes(
    pages.map((page) => ({ path: page.path, handle: page })),
    pathname,
  )?.at(-1)
  if (!at) return undefined
  const page = at.route.handle
  const params = Object.fromEntries(
    Object.entries(at.params).flatMap(([name, value]) => (value ? [[name, value]] : [])),
  )
  const within = placed(page.within, params)
  const object = placed(
    page.object,
    page.object?.in === 'query' ? Object.fromEntries(new URLSearchParams(search)) : params,
  )
  const view = (page.view && new URLSearchParams(search).get(page.view)) || undefined
  return {
    id: page.id,
    ...(view === undefined ? {} : { view }),
    params,
    object: object && { ...object, ...(within ? { within } : {}) },
    within,
  }
}
