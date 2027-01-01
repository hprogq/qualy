import { createHash } from 'node:crypto'
import type { ComponentType, ReactNode } from 'react'
import {
  data,
  Outlet,
  redirect,
  type unstable_RSCRouteConfig as RSCRouteConfig,
  type unstable_RSCRouteConfigEntry as RSCRouteConfigEntry,
} from 'react-router'
import type { Manifest } from '@qualy/web-runtime'
import {
  surfaceLabel,
  type BrowserSurface,
  type NamespacedId,
  type SlotSurface,
} from '@qualy/ui-contract'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { AuthorizedAs, DrawnFor } from '@qualy/web-runtime/authorized-as'
import type { Coming } from '@qualy/web-runtime/query-handoff'
import { PageBox } from '@qualy/web-runtime/page-box'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { frameRevalidation, pageRevalidation } from '@qualy/web-runtime/revalidation'
import { reframing, revisiting } from '@qualy/web-runtime/revisit'
import { SurfaceScope } from '@qualy/web-runtime/surface-scope'
import { hashKey, type DehydratedState } from '@tanstack/query-core'
import {
  drawnAhead,
  loadPrefetch,
  loadSurface,
  renderRequest,
  routesAsked,
  type RenderRequest,
  type RequestedSlot,
} from './request.ts'

// The authorized manifest as a route tree the server renders
// (docs/adr/0012-rsc-data-mode.md).
//
// Pages grouped under
// the layout they name, the origin sent home, an address an anonymous
// viewer cannot place sent to sign in first - with every route named by the
// surface it renders, so a route id is a product identity and never a
// module path. What each route renders is chosen here, on the server, from
// the request's own surface table; the browser is handed the result.

/** what a page about a failure is told: where home is, for whoever has one */
interface FailureProps {
  readonly homePath?: string | undefined
}

/** the host's client components a route is drawn in; each a client reference */
export interface RouteFrames {
  /** HTML and shared appearance, including when the document route fails. */
  readonly Html: ComponentType<{
    readonly locale: SupportedLocale
    readonly releaseId: string
    readonly title?: string | undefined
    readonly nonce?: string | undefined
    readonly width?: RenderRequest['width']
    readonly theme?: RenderRequest['theme']
    /** the request it is drawn for: the number of what fails in it */
    readonly requestId?: string | undefined
    readonly children: ReactNode
  }>
  readonly DocumentError: ComponentType<FailureProps>
  readonly PageError: ComponentType<FailureProps>
  readonly LayoutError: ComponentType<FailureProps>
  /** the document's runtime providers and the routes under them */
  readonly Document: ComponentType<{
    readonly manifest: Manifest
    /** authorized slot items declared by the current layout */
    readonly slots: Readonly<Record<string, Readonly<Record<string, ComponentType<any>>>>>
    readonly locale: SupportedLocale
    /** the moment the server drew the document, for the clock reads in it */
    readonly renderedAt: number
    /** the zone the reader's device keeps, when it has said one */
    readonly zone?: string | undefined
    /**
     * What the page's server entry read first, for the query cache every
     * surface of the document reads from - layouts and slots as much as the
     * page - before any of them asks
     */
    readonly hydration?: DehydratedState | undefined
    readonly coming?: readonly Coming[] | undefined
    readonly initialWorkspaceCapabilities?: readonly string[] | undefined
    readonly children: ReactNode
  }>
  /** one surface, behind its own boundary and suspense */
  readonly Surface: ComponentType<{
    readonly surface: BrowserSurface
    readonly children: ReactNode
  }>
  /** a surface the manifest named and this build does not carry */
  readonly Missing: ComponentType<{ readonly surface: BrowserSurface }>
  /** an address that leads nowhere for a viewer the server recognised */
  readonly NotFound: ComponentType<{ readonly homePath?: string; readonly standalone: boolean }>
  /** an address no institution is at, and where the way in to them is */
  readonly Nowhere: ComponentType<{ readonly entrance?: string }>
  /** a viewer with no page at all */
  readonly Empty: ComponentType
}

export interface ServerRoutesOptions {
  readonly manifest: Manifest
  readonly frames: RouteFrames
  /** the page the bare origin goes to, by path; the first routable page otherwise */
  readonly homePath?: string
  /** where an anonymous viewer signs in, by page id */
  readonly signInPage?: NamespacedId
}

type Page = Manifest['pages'][number]

/** a matched route, as a server component of the route tree is told about it */
interface RouteMatch {
  readonly id: string
  readonly params: Readonly<Record<string, string | undefined>>
}

const pageHref = (page: Page, next: string) =>
  `${page.path}?${new URLSearchParams({ next }).toString()}`

const stamps = new WeakMap<Manifest, string>()

/**
 * What the reader may do, in a word: a page drawn on its own is held by it against
 * the frames it is put in (@qualy/web-runtime/authorized-as).
 */
export const stampOf = (manifest: Manifest): string => {
  const known = stamps.get(manifest)
  if (known !== undefined) return known
  const stamp = createHash('sha256')
    .update(JSON.stringify(manifest))
    .digest('base64url')
    .slice(0, 22)
  stamps.set(manifest, stamp)
  return stamp
}

/** what a page that held no answer in time hands over beside the reads that follow */
const NOTHING_HELD: DehydratedState = { queries: [], mutations: [] }

/**
 * One surface the manifest named, drawn in its frame, or said to be missing.
 * Handed its route's params: a page's server entry reads for the address
 * asked for (`params`), and a page drawn in the browser alone ignores them.
 */
const surfaceRoute = (surface: BrowserSurface, frames: RouteFrames) =>
  async function SurfaceRoute({
    params,
  }: {
    params?: Readonly<Record<string, string | undefined>>
  }) {
    const Implementation = await loadSurface(surface)
    return (
      <frames.Surface surface={surface}>
        {Implementation === undefined ? (
          <frames.Missing surface={surface} />
        ) : (
          <Implementation params={params ?? {}} />
        )}
      </frames.Surface>
    )
  }

const authorizedSlots = async (manifest: Manifest, references: readonly SlotSurface[]) => {
  const found: Record<string, Record<string, ComponentType<any>>> = {}
  await Promise.all(
    references.map(async (surface) => {
      const { slot, id } = surface
      if (!manifest.slots[slot]?.some((item) => item.id === id)) return
      const implementation = await loadSurface(surface)
      if (implementation !== undefined) (found[slot] ??= {})[id] = implementation
    }),
  )
  return found
}

export const serverRoutes = ({
  manifest,
  frames,
  homePath,
  signInPage,
}: ServerRoutesOptions): RSCRouteConfig => {
  const byLayout = new Map<string, Page[]>()
  for (const page of manifest.pages) {
    byLayout.set(page.layout, [...(byLayout.get(page.layout) ?? []), page])
  }
  const provided = new Set(manifest.layouts.map((layout) => layout.contract))
  const routable = manifest.pages.filter((page) => provided.has(page.layout))
  const home = routable.find((page) => page.path === homePath) ?? routable[0]
  const shell = home?.layout
  // each as it is asked for by a failure, told where the way home leads
  const told = (Failure: ComponentType<FailureProps>) =>
    function Failed() {
      return <Failure homePath={home?.path} />
    }

  // no institution's address: what is not there is not found, by its status too
  const { elsewhere } = manifest
  const nowhere =
    elsewhere?.kind === 'nowhere'
      ? {
          loader: () => data(null, { status: 404 }),
          Component: function Nowhere() {
            return (
              <frames.Nowhere
                {...(elsewhere.entrance === undefined ? {} : { entrance: elsewhere.entrance })}
              />
            )
          },
        }
      : undefined
  const index: RSCRouteConfigEntry =
    nowhere !== undefined
      ? { id: 'qualy:home', index: true, ...nowhere }
      : home
        ? { id: 'qualy:home', index: true, loader: () => redirect(home.path) }
        : { id: 'qualy:home', index: true, Component: frames.Empty }
  const signIn =
    manifest.viewer === 'anonymous' && signInPage !== undefined
      ? routable.find((page) => page.id === signInPage)
      : undefined
  const catchAll: RSCRouteConfigEntry =
    nowhere !== undefined
      ? { id: 'qualy:unplaced', path: '*', ...nowhere }
      : signIn !== undefined
        ? {
            id: 'qualy:unplaced',
            path: '*',
            loader: ({ request }) => {
              const url = new URL(request.url)
              return redirect(pageHref(signIn, `${url.pathname}${url.search}${url.hash}`))
            },
          }
        : {
            id: 'qualy:unplaced',
            path: '*',
            ...(elsewhere !== undefined && { loader: () => data(null, { status: 404 }) }),
            Component: function Unplaced() {
              return (
                <frames.NotFound
                  {...(home === undefined ? {} : { homePath: home.path })}
                  standalone={shell === undefined}
                />
              )
            },
          }

  // which page a matched route draws, by the route's id
  const pageOfRoute = new Map(
    routable.map((page) => [surfaceLabel({ kind: 'page', id: page.id }), page] as const),
  )
  /**
   * What the matched page reads first, read before the document is drawn:
   * the page is not the first to ask - the layout's bar over it reads the
   * same subject - so the answers go to the top of the document, where
   * every surface finds them before it asks.
   */
  const firstReads = async (matches: readonly RouteMatch[], slotKeys: readonly string[]) => {
    const match = matches.findLast((candidate) => pageOfRoute.has(candidate.id))
    const page = match === undefined ? undefined : pageOfRoute.get(match.id)
    const { url } = renderRequest()
    const address = { params: match?.params ?? {}, url, manifest }
    const slotReads = slotKeys.flatMap((slot) =>
      (manifest.slots[slot] ?? []).map(async ({ id }) => {
        const prefetch = await loadPrefetch({ kind: 'slot', slot, id })
        return prefetch?.(address)
      }),
    )
    const [fromPage, ...fromSlots] = await Promise.all([
      page === undefined
        ? undefined
        : loadPrefetch({ kind: 'page', id: page.id }).then((prefetch) => prefetch?.(address)),
      ...slotReads,
    ])
    // A page can request domain slots whose reads are owned by other plugins,
    // and so can a layout's slot: an assistant's cards are drawn by whoever
    // made what is on them. Prepare those through the same public seam as
    // layout slots, once each, with everything either will hand them.
    const requested = new Map<string, RequestedSlot>()
    for (const reference of [fromPage, ...fromSlots].flatMap((x) => x?.slotReferences ?? [])) {
      const { kind, slot, id, contexts = [] } = reference
      if (slotKeys.includes(slot)) continue
      if (!(manifest.slots[slot] ?? []).some((item) => item.id === id)) continue
      const key = `${slot}:${id}`
      const before = requested.get(key)?.contexts ?? []
      requested.set(key, { kind, slot, id, contexts: [...before, ...contexts] })
    }
    const fromPageSlots = await Promise.all(
      [...requested.values()].map(async (reference) => {
        const prefetch = await loadPrefetch(reference)
        return prefetch?.({ ...address, contexts: reference.contexts ?? [] })
      }),
    )
    const states = [fromPage, ...fromSlots, ...fromPageSlots].flatMap((result) =>
      result?.hydration === undefined ? [] : [result.hydration],
    )
    // Two of them may read one thing, one waiting for it and the other not:
    // it is held, then, and nothing about it is still to come.
    const known = new Set(states.flatMap(({ queries }) => queries.map((read) => read.queryHash)))
    const coming = [fromPage, ...fromSlots, ...fromPageSlots]
      .flatMap((result) => result?.coming ?? [])
      .filter(({ queryKey }) => {
        const hash = hashKey(queryKey)
        return !known.has(hash) && known.add(hash)
      })
    // A page drawn ahead is put up at some later time, and what a prefetch had to
    // read to decide by would be old by then: it is the page's to read.
    const later = drawnAhead() !== undefined
    return {
      hydration:
        later || states.length === 0
          ? undefined
          : {
              queries: states.flatMap((state) => state.queries),
              mutations: states.flatMap((state) => state.mutations),
            },
      coming: later ? [] : coming,
      // who the reader is in the open workspace, from whichever surface
      // prepares the workspace - its bar, usually - rather than from
      // whichever page happens to be open under it
      workspaceCapabilities: [fromPage, ...fromSlots].find(
        (result) => result?.workspaceCapabilities !== undefined,
      )?.workspaceCapabilities,
      slotReferences: [...requested.values()],
    }
  }

  const stamp = stampOf(manifest)

  /**
   * One page. With a whole document its first reads were made above, where
   * the frames find them too; drawn on its own, inside frames that stand as
   * they are, it makes and brings them itself.
   */
  const pageRoute = (page: Page) => {
    const surface = { kind: 'page', id: page.id } as const
    const draw = surfaceRoute(surface, frames)
    // known by the page it is, so that going to another is one leaving and one
    // coming, and going on within one is neither
    const named = (drawn: ReactNode) => <PageBox key={page.id}>{drawn}</PageBox>
    return async function PageRoute({
      params = {},
    }: {
      params?: Readonly<Record<string, string | undefined>>
    }) {
      const asked = routesAsked()
      if (asked === undefined || asked.has('qualy:document')) return named(await draw({ params }))
      const [drawn, first] = await Promise.all([
        draw({ params }),
        firstReads([{ id: surfaceLabel(surface), params }], []),
      ])
      const slots = await authorizedSlots(manifest, first.slotReferences)
      const content = (
        <SurfaceScope surfaces={{ slots }}>
          <DrawnFor stamp={stamp} />
          {named(drawn)}
        </SurfaceScope>
      )
      return first.hydration === undefined && first.coming.length === 0 ? (
        content
      ) : (
        <QueryHydration state={first.hydration ?? NOTHING_HELD} coming={first.coming}>
          {content}
        </QueryHydration>
      )
    }
  }

  const layouts: RSCRouteConfigEntry[] = manifest.layouts.map((layout) => ({
    id: surfaceLabel({ kind: 'layout', id: layout.contract }),
    Component: surfaceRoute({ kind: 'layout', id: layout.contract }, frames),
    ErrorBoundary: told(frames.LayoutError),
    shouldRevalidate: frameRevalidation,
    loader: () => null,
    clientLoader: reframing,
    children: [
      ...(byLayout.get(layout.contract) ?? []).map((page): RSCRouteConfigEntry => ({
        id: surfaceLabel({ kind: 'page', id: page.id }),
        path: page.path,
        Component: pageRoute(page),
        ErrorBoundary: told(frames.PageError),
        shouldRevalidate: pageRevalidation,
        // nothing of its own, and there for the browser's to have a server
        // to turn to: a route without one is never asked again
        loader: () => null,
        clientLoader: revisiting,
      })),
      // a page at the origin is where the origin leads, and is not sent there
      ...(layout.contract === shell ? (home?.path === '/' ? [catchAll] : [index, catchAll]) : []),
    ],
  }))

  return [
    {
      id: 'qualy:document',
      path: '',
      shouldRevalidate: frameRevalidation,
      Layout: function DocumentLayout({ children }: { children: ReactNode }) {
        const { locale, release, nonce, routeTitle, width, theme, correlation } = renderRequest()
        return (
          <frames.Html
            locale={locale}
            releaseId={release.releaseId}
            title={routeTitle}
            nonce={nonce}
            width={width}
            theme={theme}
            requestId={correlation?.requestId}
          >
            {children}
          </frames.Html>
        )
      },
      ErrorBoundary: told(frames.DocumentError),
      Component: async function DocumentRoute({
        matches = [],
      }: {
        matches?: readonly RouteMatch[]
      }) {
        const layout = manifest.layouts.find(({ contract }) =>
          matches.some(({ id }) => id === surfaceLabel({ kind: 'layout', id: contract })),
        )
        const slotKeys =
          layout === undefined ? [] : (renderRequest().surfaces.layoutSlots[layout.contract] ?? [])
        const layoutReferences = slotKeys.flatMap((slot) =>
          (manifest.slots[slot] ?? []).map(({ id }): SlotSurface => ({ kind: 'slot', slot, id })),
        )
        const [slots, first] = await Promise.all([
          authorizedSlots(manifest, layoutReferences),
          firstReads(matches, slotKeys),
        ])
        const pageSlots = await authorizedSlots(manifest, first.slotReferences)
        return (
          <frames.Document
            manifest={manifest}
            slots={slots}
            hydration={first.hydration}
            coming={first.coming}
            initialWorkspaceCapabilities={first.workspaceCapabilities}
            locale={renderRequest().locale}
            renderedAt={renderRequest().renderedAt}
            zone={renderRequest().zone}
          >
            <AuthorizedAs stamp={stamp}>
              <SurfaceScope surfaces={{ slots: pageSlots }}>
                <Outlet />
              </SurfaceScope>
            </AuthorizedAs>
          </frames.Document>
        )
      },
      children: shell === undefined ? [...layouts, index, catchAll] : layouts,
    },
  ]
}
