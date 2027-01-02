import { withRoutePolicies } from '@qualy/web-rsc/route-policies'
import { randomUUID } from 'node:crypto'
import type { ComponentProps } from 'react'
import FontStyles from './font-styles.tsx'
import { createTemporaryReferenceSet, renderToReadableStream } from '@vitejs/plugin-rsc/rsc'
import {
  matchRoutes,
  unstable_matchRSCServerRequest as matchRSCServerRequest,
  type unstable_RSCPayload as RSCPayload,
} from 'react-router'
import { Api } from '@qualy/api-kit/local'
import { appApiGroup } from '@qualy/app-contract'
import { ANONYMOUS_IDENTITY, QUALY_IDENTITY_HEADER, QUALY_REQUEST_ID_HEADER } from '@qualy/api-kit'
import { localeOfRequest } from '@qualy/api-kit/locale'
import {
  type PageAhead,
  type PageAsked,
  PAGES_AHEAD_PATH,
  pagesAskedOf,
  primaryNavigation,
  SLOT_REFERENCE_PATH,
  type SlotAnswer,
  slotSurfacesOf,
  surfaceLabel,
} from '@qualy/ui-contract'
import { SIGN_IN_PAGE } from '@qualy/auth-contract/sign-in-failure'
import { withDocumentLocale } from '@qualy/web-rsc/document-locale'
import { firstPageHref } from '@qualy/web-rsc/first-page'
import {
  drawnAhead,
  loadSurface,
  readApi,
  renderRequest,
  withRenderRequest,
  type RenderRequest,
} from '@qualy/web-rsc/request'
import { serverRoutes, stampOf } from '@qualy/web-rsc/routes'
import * as surfaces from 'virtual:qualy/surfaces'
import { webRelease } from 'virtual:qualy/release'
import {
  QUALY_CLIENT_PROTOCOL_HEADER,
  QUALY_CLIENT_RELEASE_HEADER,
  QUALY_RENDER_REFUSED_HEADER,
  type RenderRefusal,
} from '@qualy/release-contract'
import {
  publishRenderDiagnostic,
  reportRenderFailure,
  type RenderCorrelation,
} from '@qualy/release-contract/render-diagnostics'
import { identityOfManifest } from '@qualy/web-runtime/document-identity'
import { DOCUMENT_ZONE_COOKIE, readableDocumentZone } from '@qualy/web-runtime/document-zone'
import type { Manifest } from '@qualy/web-runtime'
import { Document } from './Document.tsx'
import { drawnFor, WIDTH_COOKIE } from '@qualy/ui/drawn-width'
import { THEME_COOKIE, themeChoiceOf } from '@qualy/web-runtime/theme-choice'
import { HtmlDocument } from './html-document.tsx'
import { DocumentError, LayoutError, PageError } from './route-error.tsx'
import { unavailableDocument } from './emergency-document.ts'
import { sessionClearings, withCookies } from './session-clearing.ts'
import { matchedPage } from './route-telemetry.ts'
import { documentCookies } from './document-cookies.ts'
import { codeOfSurfaces } from './surface-code.ts'
import { Empty, Missing, NotFound, Nowhere, Surface } from './frames.tsx'

// The server component half of a document request
// (docs/adr/0012-rsc-data-mode.md): who is asking, in which language, and
// what they may see - read once, through the same api the page uses - and
// the route tree that answer makes, rendered for React Router to send on.
//
// Only reads. A render is a GET or a HEAD; nothing here decodes an action
// or loads a server function, so no request can make this run one.

const appApi = Api.local(appApiGroup)

// where the api answers when the host does not say: the development server's
// backend beside it
const defaultApiOrigin =
  process.env['QUALY_RENDER_API_ORIGIN'] ?? `http://127.0.0.1:${process.env['PORT'] ?? '3000'}`

const renderRequestOf = (request: Request, context: RenderContext): RenderRequest => {
  const headers = Object.fromEntries(request.headers)
  const cookies = documentCookies(request.headers.get('cookie'))
  return {
    url: new URL(request.url),
    reads: new Map(),
    renderedAt: Date.now(),
    locale: localeOfRequest({ headers, cookies }),
    zone: readableDocumentZone(cookies[DOCUMENT_ZONE_COOKIE]),
    width: drawnFor({
      cookie: cookies[WIDTH_COOKIE],
      userAgent: request.headers.get('user-agent'),
      mobile: request.headers.get('sec-ch-ua-mobile'),
    }),
    theme: themeChoiceOf(cookies[THEME_COOKIE]),
    release: { releaseId: webRelease.releaseId, clientProtocol: webRelease.clientProtocol },
    apiOrigin: context.apiOrigin ?? defaultApiOrigin,
    dispatchApi: context.dispatchApi,
    host: context.publicHost ?? request.headers.get('host') ?? undefined,
    correlation: { requestId: context.requestId, traceId: context.traceId },
    traceparent: context.traceparent,
    cookie: request.headers.get('cookie') ?? undefined,
    signal: request.signal,
    surfaces,
  }
}

/** a personalised render is the reader's alone: never kept, by anybody */
const PRIVATE = { 'cache-control': 'private, no-store' } as const

/**
 * A navigation of an open page refused before anything is rendered for it.
 * The page's own fetch reads the marker and keeps the page as it is; the
 * router never sees this response.
 */
const refused = (refusal: RenderRefusal) =>
  new Response(JSON.stringify({ refused: refusal }), {
    status: 409,
    headers: {
      ...PRIVATE,
      'content-type': 'application/json',
      [QUALY_RENDER_REFUSED_HEADER]: refusal,
    },
  })

/** what an open page says about itself on every navigation; a new document says nothing */
const declarationOf = (request: Request) => ({
  release: request.headers.get(QUALY_CLIENT_RELEASE_HEADER) ?? undefined,
  protocol: request.headers.get(QUALY_CLIENT_PROTOCOL_HEADER) ?? undefined,
  identity: request.headers.get(QUALY_IDENTITY_HEADER) ?? undefined,
})

/**
 * The page against who is signed in, as the session middlewares judge a
 * request (docs/adr/0013-document-identity.md), with the manifest as the
 * answer to who that is: the same person goes on; nobody signed in is a
 * session the page's person can come back to; anybody else is not the
 * page's; a page that said nothing is broken.
 */
const identityRefusal = (
  declared: string | undefined,
  manifest: { readonly viewer: string; readonly identity?: string | undefined },
): RenderRefusal | undefined => {
  if (declared === undefined || declared === '') return 'unasserted'
  const signedIn = identityOfManifest(manifest)
  if (declared === signedIn) return undefined
  return signedIn === ANONYMOUS_IDENTITY ? 'session' : 'identity-changed'
}

function DocumentHtml({ children, ...props }: ComponentProps<typeof HtmlDocument>) {
  return (
    <HtmlDocument {...props}>
      <FontStyles />
      {children}
    </HtmlDocument>
  )
}

/** the page a reader comes to first, for whoever has one */
const homePathOf = (manifest: Manifest): string | undefined =>
  (
    (manifest.collections[primaryNavigation.key] ?? []) as readonly {
      readonly target: { readonly kind: string; readonly path?: string }
    }[]
  ).find((item) => item.target.kind === 'page')?.target.path

const routes = new WeakMap<Manifest, ReturnType<typeof serverRoutes>>()

/** the routes of a reader, once for all the pages one request has drawn */
const routesOf = (manifest: Manifest) => {
  const known = routes.get(manifest)
  if (known !== undefined) return known
  const homePath = homePathOf(manifest)
  const made = serverRoutes({
    manifest,
    frames: {
      Html: DocumentHtml,
      Document,
      DocumentError,
      LayoutError,
      PageError,
      Surface,
      Missing,
      NotFound,
      Nowhere,
      Empty,
    },
    ...(homePath === undefined ? {} : { homePath }),
    signInPage: SIGN_IN_PAGE,
  })
  routes.set(manifest, made)
  return made
}

/**
 * What of an answer is written out. A document brings the whole catalog of routes,
 * once and for all of its navigations; a page drawn ahead is put into a router that
 * has it, which reads nothing but the page.
 */
const written = (payload: RSCPayload): RSCPayload =>
  drawnAhead() !== undefined && payload.type === 'render'
    ? { ...payload, patches: undefined }
    : withRoutePolicies(payload)

const renderServer = async (
  request: Request,
  manifest: Manifest,
  onRoute?: (route: string, kind: 'document' | 'rsc') => void,
  /** told whether a page was found and drawn, and not a way elsewhere or what is wrong */
  onDrawn?: (drawn: boolean) => void,
) => {
  const correlation = renderRequest().correlation
  return matchRSCServerRequest({
    createTemporaryReferenceSet,
    request,
    // The authorized manifest already describes the full route catalog.
    // Lazy discovery adds route-context updates during deferred hydration.
    routeDiscovery: { mode: 'initial' },
    routes: routesOf(manifest),
    onError: (error) => {
      if (request.signal.aborted) return
      reportRenderFailure('flight', error, correlation)
    },
    generateResponse(match, options) {
      const headers = new Headers(match.headers)
      headers.set('cache-control', PRIVATE['cache-control'])
      // Flight URLs name the transport, not the route. Use the router's
      // authorized match for both a new document and a client navigation.
      const leaf = match.payload.type === 'render' ? match.payload.matches.at(-1) : undefined
      const page = matchedPage(manifest.pages, leaf?.id)
      onDrawn?.(page !== undefined && match.payload.type === 'render' && !match.payload.errors)
      // Only the authorized manifest may name telemetry, never the request URL.
      if (page !== undefined)
        onRoute?.(page.path, new URL(request.url).pathname.endsWith('.rsc') ? 'rsc' : 'document')
      // A failure in the render reaches the page as an error carrying this
      // request's id as its digest, so the page names the same problem
      // number before it hydrates as after, and as the server's log does.
      // The router's own markers (redirects, responses) keep theirs.
      const requestId = correlation?.requestId
      const stream = withRenderRequest({ ...renderRequest(), routeTitle: page?.title }, () =>
        renderToReadableStream(written(match.payload), {
          ...options,
          onError: (error: unknown) =>
            options.onError(error) ?? (request.signal.aborted ? undefined : requestId),
        }),
      )
      return new Response(stream, {
        status: match.statusCode,
        headers,
      })
    },
  })
}

/**
 * The components of the items somebody is about to see, by the manifest of
 * whoever asks. One that is not theirs, or not in this build, is answered as
 * that beside the others; an answer with none in it says so by its status.
 */
const renderSlotReferences = async (scope: RenderRequest, manifest: Manifest) => {
  const asked = slotSurfacesOf(scope.url.searchParams)
  if (asked === undefined) return new Response(null, { status: 400, headers: PRIVATE })
  const answers = await Promise.all(
    asked.map(async (surface): Promise<SlotAnswer<unknown>> => {
      const { slot, id } = surface
      const items = Object.hasOwn(manifest.slots, slot) ? manifest.slots[slot] : undefined
      if (items?.some((item) => item.id === id) !== true) return { kind: 'denied' }
      const component = await loadSurface(surface)
      return component === undefined ? { kind: 'missing' } : { kind: 'found', component }
    }),
  )
  if (!answers.some(({ kind }) => kind === 'found')) {
    const status = answers.some(({ kind }) => kind === 'missing') ? 409 : 404
    return new Response(null, { status, headers: PRIVATE })
  }
  // The raw references are fields of the result. Nothing renders the
  // components here, and the request can never supply their props.
  return new Response(renderToReadableStream(answers, { signal: scope.signal }), {
    headers: { ...PRIVATE, 'content-type': 'text/x-component' },
  })
}

/** the page of an address, drawn ahead of anybody going to it; nothing where there is none for the reader */
const drawAhead = async (
  scope: RenderRequest,
  manifest: Manifest,
  { pathname, framed }: PageAsked,
): Promise<PageAhead | undefined> => {
  const url = new URL(`${pathname.replace(/\/$/, '')}.rsc`, scope.url)
  const id = matchRoutes(
    manifest.pages.map((page) => ({
      path: page.path,
      id: surfaceLabel({ kind: 'page', id: page.id }),
    })),
    pathname,
  )?.at(-1)?.route.id
  if (id === undefined) return undefined
  if (!framed) url.searchParams.set('_routes', id)
  const ahead = { reads: new Map(), surfaces: new Set<string>() }
  let drawn = false
  const response = await withRenderRequest({ ...scope, url, ahead }, () =>
    renderServer(new Request(url, { signal: scope.signal }), manifest, undefined, (is) => {
      drawn = is
    }),
  )
  const flight = await response.text()
  if (!drawn) return undefined
  return {
    pathname,
    framed,
    stamp: stampOf(manifest),
    flight,
    reads: [...ahead.reads.values()],
    code: await codeOfSurfaces(ahead.surfaces),
  }
}

/**
 * The pages somebody's navigation leads to, a line to each as it is drawn. Asked
 * for by a page that has nothing else to do, so they are drawn one after another.
 */
const renderPagesAhead = async (scope: RenderRequest, manifest: Manifest) => {
  const asked = pagesAskedOf(scope.url.searchParams)
  if (asked === undefined) return new Response(null, { status: 400, headers: PRIVATE })
  // what the page holds is still what the reader may do
  if (asked.held === stampOf(manifest)) return new Response(null, { status: 204, headers: PRIVATE })
  const lines: string[] = []
  for (const one of asked.pages) {
    const page = await drawAhead(scope, manifest, one)
    if (page !== undefined) lines.push(JSON.stringify(page))
  }
  return new Response(lines.join('\n'), {
    headers: { ...PRIVATE, 'content-type': 'application/x-ndjson; charset=utf-8' },
  })
}

/**
 * What the host serving this handler hands each request beside it: the
 * nonce its content security policy for this response names, when it sends
 * one (packages/plugins/infra/web/src/server/shell-policy.ts).
 */
export interface RenderContext extends RenderCorrelation {
  readonly nonce?: string | undefined
  /**
   * Where the api this render reads through answers: the host's own, as it
   * listens. Unsaid, the development backend beside a development server.
   */
  readonly apiOrigin?: string | undefined
  readonly dispatchApi?: RenderRequest['dispatchApi']
  readonly traceparent?: string | undefined
  /**
   * The host the reader addressed, as the host serving this resolved it: every
   * read goes out to the same one, for it says which tenant they are at.
   */
  readonly publicHost?: string | undefined
  /** The matched manifest route template, never the request URL. */
  readonly onRoute?: ((route: string, kind: 'document' | 'rsc') => void) | undefined
}

export default async function handler(
  request: Request,
  context: RenderContext = {},
): Promise<Response> {
  const requestId = context.requestId ?? randomUUID()
  const response = await handle(request, { ...context, requestId })
  const headers = new Headers(response.headers)
  headers.set(QUALY_REQUEST_ID_HEADER, requestId)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function handle(
  request: Request,
  context: RenderContext & { readonly requestId: string },
): Promise<Response> {
  const { pathname } = new URL(request.url)
  const slotReference = pathname === SLOT_REFERENCE_PATH
  const pagesAhead = pathname === PAGES_AHEAD_PATH
  const ofPage = slotReference || pagesAhead
  if (ofPage && request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { ...PRIVATE, allow: 'GET' } })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  }
  // An open page is judged before anything is rendered for it: a build that
  // is not this one, or a protocol it does not speak, could not use what this
  // build would send; a new document is this build's by definition.
  const declared = declarationOf(request)
  const fromPage = declared.protocol !== undefined || ofPage
  if (fromPage) {
    if (declared.protocol !== String(webRelease.clientProtocol)) return refused('protocol')
    if (declared.release !== webRelease.releaseId) return refused('release')
  }
  const asked = renderRequestOf(request, context)
  const correlation = { requestId: context.requestId, traceId: context.traceId }
  // Record cookies from the manifest read so they can be excluded from the
  // render response and diagnosed without logging their values.
  const heard: string[] = []
  try {
    // who is signed in, asked first and asked as nobody in particular: the
    // manifest is the one read that answers that question
    const manifest = await withRenderRequest(
      { ...asked, onSetCookie: (lines) => heard.push(...lines) },
      () => readApi(appApi, (client) => client.app.getManifest()),
    )
    const passed = sessionClearings(heard, asked.cookie)
    const clearings = passed.forwarded
    if (passed.dropped.length > 0) {
      publishRenderDiagnostic({
        ...correlation,
        level: 'warn',
        droppedCookies: passed.dropped.length,
      })
    }
    if (fromPage) {
      const refusal = identityRefusal(declared.identity, manifest)
      if (refusal !== undefined) return withCookies(refused(refusal), clearings)
    }
    // Somebody with something to answer goes there first, whichever way they
    // signed in. A page that is open stays as it is: what may not be done
    // without the answer is refused where it would be done.
    const first = fromPage ? undefined : firstPageHref(manifest, asked.url)
    if (first !== undefined) {
      return withCookies(
        new Response(null, { status: 302, headers: { ...PRIVATE, location: first } }),
        clearings,
      )
    }
    // every other read says whose the document is
    const scope: RenderRequest = {
      ...asked,
      nonce: context.nonce,
      identity:
        fromPage && declared.identity !== undefined
          ? declared.identity
          : identityOfManifest(manifest),
    }
    if (ofPage) {
      const answer = slotReference ? renderSlotReferences : renderPagesAhead
      return withCookies(
        await withDocumentLocale(scope.locale, () =>
          withRenderRequest(scope, () => answer(scope, manifest)),
        ),
        clearings,
      )
    }
    const served = await withDocumentLocale(scope.locale, () =>
      withRenderRequest(scope, () => renderServer(request, manifest, context.onRoute)),
    )
    const ssr = await import.meta.viteRsc.loadModule<typeof import('./entry.ssr.tsx')>(
      'ssr',
      'index',
    )
    return withCookies(
      await ssr.renderDocument(
        request,
        served,
        asked.locale,
        context.nonce,
        correlation,
        homePathOf(manifest) === pathname ? undefined : homePathOf(manifest),
      ),
      clearings,
    )
  } catch (error) {
    // A disconnected reader can interrupt the API reads or the HTML
    // renderer. Neither cancellation is a failed render.
    if (request.signal.aborted) return new Response(null, { status: 499 })
    // A document can still offer a way out when neither the router nor its
    // styles and scripts could be loaded. Never answer Flight with HTML.
    if (!fromPage && !asked.url.pathname.endsWith('.rsc') && asked.url.pathname !== '/.manifest') {
      reportRenderFailure('document', error, correlation)
      return unavailableDocument(asked.locale, request.method, context.requestId)
    }
    reportRenderFailure('response', error, correlation)
    return new Response(null, { status: 503, headers: PRIVATE })
  }
}
