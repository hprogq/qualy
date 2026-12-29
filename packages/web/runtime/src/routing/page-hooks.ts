import { useCallback, useEffect, useMemo, useRef } from 'react'
import { matchRoutes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import type { NamespacedId } from '@qualy/ui-contract'
import { buildPageHref, objectHref, type OpenPlace, type PageHrefOptions } from './pages.ts'
import { useManifest } from '../runtime-context.tsx'

// the manifest entry for a page reference, or undefined when the viewer
// cannot see it in this deployment. In development a path that disagrees
// with the shared reference is a loud failure: it means the server and the
// browser bundle were built from different sources.
// development-only diagnostics: the bundler replaces this at build time and
// the guard keeps the package free of both node and vite typings
declare const process: { env?: Record<string, string | undefined> } | undefined
const isDev = () => typeof process === 'undefined' || process.env?.['NODE_ENV'] !== 'production'

/** the thing the open page is about, as its declaration and the address say it */
export interface OpenObject extends OpenPlace {
  /** what it is kept in, where its page is one of that */
  readonly within?: OpenPlace | undefined
}

/** a page as somebody has it open: which one, and what its path was filled in with */
export interface OpenPage {
  readonly id: string
  readonly params: Readonly<Record<string, string>>
  readonly object?: OpenObject | undefined
  readonly within?: OpenPlace | undefined
}

/**
 * What the reader has open. Told by the address, so whatever stands beside
 * the page - an assistant, say - knows it in the server's html, before the
 * page has run.
 */
export function useOpenPage(): OpenPage | undefined {
  const manifest = useManifest()
  const { pathname, search } = useLocation()
  return useMemo(() => {
    // the page the router opens for it, never a neighbour whose parameter
    // would take the same words
    const at = matchRoutes(
      manifest.pages.map((page) => ({ path: page.path, handle: page })),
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
    return {
      id: page.id,
      params,
      object: object && { ...object, ...(within ? { within } : {}) },
      within,
    }
  }, [manifest, pathname, search])
}
const placed = (
  place: { readonly type: string; readonly param: string } | undefined,
  values: Readonly<Record<string, string>>,
): OpenPlace | undefined => {
  const id = place && values[place.param]
  return place && id ? { type: place.type, id } : undefined
}

/** the thing the open page is about, for a page that declared one */
export const useOpenObject = (): OpenObject | undefined => useOpenPage()?.object

/** the address of the page about a thing, where this viewer has one */
export function useObjectHref(): (object: OpenObject) => string | undefined {
  const manifest = useManifest()
  return useCallback(
    (object) => {
      const page = manifest.pages.find((candidate) => candidate.object?.type === object.type)
      return page && objectHref(page, object)
    },
    [manifest],
  )
}

/** goes to the page about a thing; undefined where this viewer has none */
export function useObjectVisit(): (object: OpenObject) => (() => void) | undefined {
  const navigate = useNavigate()
  const hrefOf = useObjectHref()
  return useCallback(
    (object) => {
      const href = hrefOf(object)
      return href === undefined ? undefined : () => void navigate(href)
    },
    [navigate, hrefOf],
  )
}

// navigate by naming a page instead of repeating its path; navigating to a
// page the viewer cannot see is a bug, so it fails loudly in development
// and does nothing in production rather than landing on a dead route
export function usePageNavigate() {
  const navigate = useNavigate()
  const manifest = useManifest()
  return useCallback(
    (page: NamespacedId, options: PageHrefOptions & { replace?: boolean } = {}) => {
      const entry = manifest.pages.find((candidate) => candidate.id === page)
      if (!entry) {
        const message = `cannot navigate to ${page}: not visible in the current manifest`
        if (isDev()) throw new Error(message)
        console.error(`[qualy] ${message}`)
        return
      }
      void navigate(buildPageHref(entry, options), { replace: options.replace })
    },
    [navigate, manifest],
  )
}

/**
 * Takes the reader on to another address as soon as there is one, and leaves no
 * step behind. Once: while a page is on its way the router may hand out another
 * `navigate`, and going there again breaks off the one that is arriving.
 */
export function useLeadOn(to: string | undefined): void {
  const navigate = useNavigate()
  const led = useRef<string>(undefined)
  useEffect(() => {
    if (to === undefined || led.current === to) return
    led.current = to
    void navigate(to, { replace: true })
  }, [navigate, to])
}

// One piece of screen state that belongs in the address bar: which record is
// selected, what was searched for, which anchor is in view. Keeping it here
// rather than in useState is what makes an administration screen linkable and
// survivable across a reload.
export function usePageQueryState(
  key: string,
  fallback = '',
  options?: {
    /**
     * Whether changing it is somewhere to come back to.
     *
     * A filter is not: nobody presses back expecting the search box to empty
     * one letter at a time. Opening a record is - the reader went somewhere,
     * and back is how anybody leaves.
     */
    history?: 'replace' | 'push'
  },
): [string, (next: string) => void] {
  const [params, setParams] = useSearchParams()
  const value = params.get(key) ?? fallback
  const history = options?.history ?? 'replace'
  const set = useCallback(
    (next: string) => {
      // it says so already: going where one is begins the page anew
      if ((next === '' ? fallback : next) === value) return
      setParams(
        (current) => {
          const updated = new URLSearchParams(current)
          if (next === '' || next === fallback) updated.delete(key)
          else updated.set(key, next)
          return updated
        },
        { replace: history === 'replace' },
      )
    },
    [key, fallback, history, setParams, value],
  )
  return [value, set]
}

/**
 * Several address keys written in one navigation.
 *
 * The router's functional updater reads the location the component rendered
 * with, not the result of an earlier call in the same tick - so two
 * usePageQueryState writes from one click race, and the second silently
 * drops the first. A handler that has to move two layers at once - open
 * this question AND start writing a claim on it - says so in one write.
 */
export function usePageQueryUpdate(): (
  changes: Record<string, string>,
  options?: { history?: 'replace' | 'push' },
) => void {
  const [params, setParams] = useSearchParams()
  return useCallback(
    (changes, options) => {
      // as above: with nothing to change there is nowhere to go
      if (Object.entries(changes).every(([key, next]) => next === (params.get(key) ?? ''))) return
      setParams(
        (current) => {
          const updated = new URLSearchParams(current)
          for (const [key, next] of Object.entries(changes)) {
            if (next === '') updated.delete(key)
            else updated.set(key, next)
          }
          return updated
        },
        { replace: (options?.history ?? 'replace') === 'replace' },
      )
    },
    [params, setParams],
  )
}

// The named `:name` segments of the route this screen is mounted at. The
// caller says which names it expects, and a missing one is a loud failure:
// a screen quietly reading undefined out of the router is a link bug that
// would otherwise surface as a broken api call three layers later.
export function usePageRouteParams<const Name extends string>(
  ...names: readonly Name[]
): Record<Name, string> {
  const params = useParams()
  const out = {} as Record<Name, string>
  for (const name of names) {
    const value = params[name]
    if (value === undefined) {
      throw new Error(`the current route provides no :${name} parameter`)
    }
    out[name] = value
  }
  return out
}

// items of a collection surface, already authorized and path-resolved by
// the server; the token carries the item type
