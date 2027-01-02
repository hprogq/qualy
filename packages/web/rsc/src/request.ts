/// <reference types="node" />
import { AsyncLocalStorage } from 'node:async_hooks'
import { request as overHttp } from 'node:http'
import { Readable } from 'node:stream'
import type { ComponentType } from 'react'
import { Cause, Context, Effect, Exit, Option, type Schema } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientRequest, type HttpClientError } from 'effect/http'
import {
  HttpApiClient,
  type HttpApi,
  type HttpApiEndpoint,
  type HttpApiGroup,
} from 'effect/http-api'
import { QUALY_IDENTITY_HEADER, QUALY_LOCALE_HEADER } from '@qualy/api-kit'
import type { appApiGroup } from '@qualy/app-contract'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { QUALY_CLIENT_PROTOCOL_HEADER, QUALY_CLIENT_RELEASE_HEADER } from '@qualy/release-contract'
import type { RenderCorrelation } from '@qualy/release-contract/render-diagnostics'
import {
  surfaceLabel,
  type BrowserSurface,
  type ReadAhead,
  type SlotSurface,
} from '@qualy/ui-contract'
import { hashKey, type DehydratedState, type QueryKey } from '@tanstack/query-core'
import type { Coming } from '@qualy/web-runtime/query-handoff'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import type { ThemeChoice } from '@qualy/web-runtime/theme-choice'

type Manifest = HttpApiEndpoint.Success<typeof appApiGroup.endpoints.getManifest>['Type']

// One document request, as everything rendering it sees it
// (docs/adr/0012-rsc-data-mode.md).
//
// Entered once where the request is taken and read by whatever renders
// inside it - the route tree, a plugin's server page - so nobody below has
// to be handed the request, and nobody below builds a client or a runtime of
// its own. This is the one place a server render runs an Effect: a page
// says which of its own api's reads it wants, and the read goes out over the
// same typed contract and the same network transport the browser uses, as
// the viewer who asked for the document.

/**
 * A slot item the surface will draw, and what it will hand it. An item that
 * reads for what it is handed - the draft a card is about - reads it before
 * the document is drawn, as it could not from the address alone.
 */
export interface RequestedSlot extends SlotSurface {
  readonly contexts?: readonly unknown[]
}

/**
 * What a page reads first for the address asked, before the document is
 * drawn: its server entry's `prefetch`, answering with the cache it filled
 * (@qualy/web-rsc/queries) for the whole document to be drawn from, or
 * nothing to hand over.
 */
export interface PrefetchedSurface {
  readonly hydration?: DehydratedState
  /** what had not answered when the html was to go: it follows, and the document takes it in */
  readonly coming?: readonly Coming[]
  readonly workspaceCapabilities?: readonly string[]
  readonly slotReferences?: readonly RequestedSlot[]
}

export type SurfacePrefetch = (route: {
  /** the route's params, as the address named them */
  readonly params: Readonly<Record<string, string | undefined>>
  /** the address asked for, query and all */
  readonly url: URL
  readonly manifest: Manifest
  /** for a slot item another surface draws: what it will be handed, each time it is drawn */
  readonly contexts?: readonly unknown[]
}) => Promise<PrefetchedSurface | undefined>

/** a loader for one surface's module, as the server's table holds it */
export type SurfaceLoader = () => Promise<{
  readonly default: ComponentType<any>
  /** a page's server entry: what it reads first, on the page's behalf */
  readonly prefetch?: SurfacePrefetch
}>

/** the four tables the build collected, keyed the way the manifest names surfaces */
export interface SurfaceTables {
  readonly pageComponents: Readonly<Record<string, SurfaceLoader>>
  readonly layoutComponents: Readonly<Record<string, SurfaceLoader>>
  readonly layoutSlots: Readonly<Record<string, readonly string[]>>
  readonly slotComponents: Readonly<Record<string, Readonly<Record<string, SurfaceLoader>>>>
  readonly loginComponents: Readonly<Record<string, SurfaceLoader>>
}

/**
 * What is written down of a page drawn before anybody has gone to it
 * (docs/adr/0012-rsc-data-mode.md): the reads its server entry would have made
 * for it, which the browser makes itself at the press, and the surfaces it is put
 * together from, whose code the browser fetches until then.
 */
export interface DrawnAhead {
  readonly reads: Map<string, ReadAhead>
  readonly surfaces: Set<string>
}

export interface RenderRequest {
  /** the address asked for, query and all: what a page's server entry reads first for */
  readonly url: URL
  /**
   * The moment the document is drawn: what its clock reads say in the html
   * and in the browser's first frame (@qualy/web-runtime/document-now).
   */
  readonly renderedAt: number
  /**
   * The zone the reader's device said it keeps, when it has said one: the
   * wall a device-clock time is drawn on (@qualy/web-runtime/document-zone).
   */
  readonly zone?: string | undefined
  /** the window it is drawn for, as the browser said it or by its name (@qualy/ui/drawn-width) */
  readonly width?: { readonly px: number; readonly said: boolean } | undefined
  /** the appearance its reader has chosen, as the browser said it (@qualy/web-runtime/theme-choice) */
  readonly theme?: ThemeChoice | undefined
  /** the document's language, fixed for its whole life */
  readonly locale: SupportedLocale
  /** the build this document is rendered by, named to the api as the page's would be */
  readonly release: { readonly releaseId: string; readonly clientProtocol: number }
  /** where the api answers */
  readonly apiOrigin: string
  /** The production host can dispatch the same request without a socket. */
  readonly dispatchApi?: ((request: Request) => Promise<Response>) | undefined
  /** the host the viewer addressed, and every read with them: it says which tenant they are at */
  readonly host?: string | undefined
  readonly correlation?: RenderCorrelation
  /** the trace the document is a part of (w3c `traceparent`), for every read to be told under it */
  readonly traceparent?: string | undefined
  /** the viewer's own credentials, exactly as they arrived */
  readonly cookie: string | undefined
  /**
   * whose the document is, said to the api on every read
   * (docs/adr/0013-document-identity.md): the identity an open page declared,
   * or, for a new document, the one its manifest named. Unset only while the
   * manifest itself - which asks who is signed in - is being read.
   */
  readonly identity?: string
  /**
   * Told the `Set-Cookie` lines of each read's response, one by one as the
   * api wrote them. Set only around the reads the host answers for before
   * the document goes out; any other read's cookies are nobody's to pass on.
   */
  readonly onSetCookie?: (lines: readonly string[]) => void
  /**
   * The nonce the host's content security policy lets this document's inline
   * scripts run by, made fresh for each document; none where no policy asks.
   */
  readonly nonce?: string | undefined
  /** The title of the authorized page matched by the router for this render. */
  readonly routeTitle?: string | undefined
  /**
   * The reads this request has made under a query key, each made once
   * however many parts of the document ask: the bar over a batch's pages and
   * the page under it read the same batch.
   */
  readonly reads?: Map<string, Promise<Exit.Exit<unknown, unknown>>>
  /** set for a page nobody has gone to yet, which is drawn with nothing read for it */
  readonly ahead?: DrawnAhead
  /** ends when the reader goes away: every read below is cancelled with it */
  readonly signal: AbortSignal
  readonly surfaces: SurfaceTables
}

const store = new AsyncLocalStorage<RenderRequest>()

export const renderCorrelation = (): RenderCorrelation | undefined => store.getStore()?.correlation

/** runs `render` for `request`, including everything it starts */
export const withRenderRequest = <A>(request: RenderRequest, render: () => A): A =>
  store.run(request, render)

/** what to write down where a page is drawn ahead of anybody going to it, and nothing otherwise */
export const drawnAhead = (): DrawnAhead | undefined => store.getStore()?.ahead

/** the request being rendered; a render outside one is a bug in the host */
export const renderRequest = (): RenderRequest => {
  const request = store.getStore()
  if (request === undefined) throw new Error('rendered outside a document request')
  return request
}

/**
 * Who is reading. A client is made out of a whole api - every endpoint's codecs, a
 * few milliseconds each time - and is the same for everybody, so there is one of it
 * for each api, and the reader is told to it with every read.
 */
const Reading = Context.Reference<RenderRequest | undefined>('@qualy/web-rsc/Reading', {
  defaultValue: () => undefined,
})

/**
 * The transport a render reads through: the viewer's cookie, the document's
 * language and the build's identity, and nothing else. In particular not the
 * activity mark: a render is not the reader pressing anything, and counted as
 * use it would keep a shared device's session alive for whoever comes next.
 */
const asTheViewer = HttpClient.mapRequestEffect((asked: HttpClientRequest.HttpClientRequest) =>
  Effect.gen(function* () {
    const request = yield* Reading
    // nobody reads outside of a document, and nothing may go out as nobody's
    if (request === undefined)
      return yield* Effect.die(new Error('read outside a document request'))
    return asked.pipe(
      HttpClientRequest.prependUrl(request.apiOrigin),
      HttpClientRequest.setHeaders({
        ...(request.host === undefined ? {} : { host: request.host }),
        ...(request.cookie === undefined ? {} : { cookie: request.cookie }),
        ...(request.identity === undefined ? {} : { [QUALY_IDENTITY_HEADER]: request.identity }),
        ...(request.traceparent === undefined ? {} : { traceparent: request.traceparent }),
        [QUALY_LOCALE_HEADER]: request.locale,
        [QUALY_CLIENT_RELEASE_HEADER]: request.release.releaseId,
        [QUALY_CLIENT_PROTOCOL_HEADER]: String(request.release.clientProtocol),
      }),
    )
  }),
)

const clients = new WeakMap<object, unknown>()

const clientOf = <ApiId extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<ApiId, Groups>,
): HttpApiClient.Client<Groups> => {
  const made = clients.get(api) as HttpApiClient.Client<Groups> | undefined
  if (made !== undefined) return made
  const client = Effect.runSync(
    HttpApiClient.make(api, { transformClient: asTheViewer }).pipe(
      Effect.provide(FetchHttpClient.layer),
    ) as Effect.Effect<HttpApiClient.Client<Groups>>,
  )
  clients.set(api, client)
  return client
}

/**
 * The same request over a socket of its own. `fetch` puts the host of the
 * address it connects to on every request, whatever it is given, and a read
 * has to arrive addressed as its reader was.
 */
const addressed = (request: Request): Promise<Response> =>
  new Promise((resolve, reject) => {
    const asked = overHttp(
      request.url,
      {
        method: request.method,
        headers: Object.fromEntries(request.headers),
        signal: request.signal,
      },
      (answer) => {
        const headers = new Headers()
        for (let at = 0; at < answer.rawHeaders.length; at += 2)
          headers.append(answer.rawHeaders[at]!, answer.rawHeaders[at + 1]!)
        const status = answer.statusCode!
        // a status that has no body may not be given one, not even an empty one
        const bodiless = status === 204 || status === 304
        if (bodiless) answer.resume()
        resolve(
          new Response(bodiless ? null : (Readable.toWeb(answer) as ReadableStream), {
            status,
            headers,
          }),
        )
      },
    )
    asked.on('error', reject)
    // a render only reads: there is no body to send
    asked.end()
  })

/** the network, telling the request's listener what cookies each response set */
const listened = (request: RenderRequest): typeof globalThis.fetch => {
  const heard = request.onSetCookie
  const dispatch = request.dispatchApi ?? (request.host === undefined ? undefined : addressed)
  if (heard === undefined && dispatch === undefined) return globalThis.fetch
  return async (input, init) => {
    const response = await (dispatch === undefined
      ? globalThis.fetch(input, init)
      : dispatch(new Request(input, init)))
    if (heard !== undefined) {
      const lines = response.headers.getSetCookie()
      if (lines.length > 0) heard(lines)
    }
    return response
  }
}

const reading = <ApiId extends string, Groups extends HttpApiGroup.Constraint, A, E>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  read: (client: HttpApiClient.Client<Groups>) => Effect.Effect<A, E>,
  request: RenderRequest,
  /** told the moment the read goes out, for telling a request never formed */
  onSent?: () => void,
) => {
  const network = listened(request)
  return read(clientOf(api)).pipe(
    Effect.provideService(Reading, request),
    // No span of the client's own: nothing here exports one, and as the parent
    // it would name to the api it took every read out of the document's trace.
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
    Effect.provideService(
      FetchHttpClient.Fetch,
      onSent === undefined
        ? network
        : (input, init) => {
            onSent()
            return network(input, init)
          },
    ),
  )
}

/**
 * A read whose request could not even be written: the address it was asked
 * from holds a value the contract does not accept - somebody typed "xxx"
 * where a record's id goes. Nothing was asked of the server, so there is no
 * answer to hand the page; the page asks for itself and says what it says
 * for an address that names nothing. Before this, the client's refusal to
 * encode reached the render as a schema failure and took the whole document
 * down with it.
 */
export const READ_UNFORMABLE = 'READ_UNFORMABLE'

const unformable = { _tag: READ_UNFORMABLE } as const

/** whether the cause is the client refusing to write the request at all */
const refusedToEncode = (cause: Cause.Cause<unknown>): boolean => {
  if (Cause.hasDies(cause)) return false
  const failure = Cause.findErrorOption(cause)
  return (
    Option.isSome(failure) &&
    typeof failure.value === 'object' &&
    failure.value !== null &&
    (failure.value as { _tag?: unknown })._tag === 'SchemaError'
  )
}

/**
 * Reads through an api contract as the viewer of the document being
 * rendered. Rejects with the read's own failure, as its tagged value.
 */
export const readApi = <ApiId extends string, Groups extends HttpApiGroup.Constraint, A, E>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  read: (client: HttpApiClient.Client<Groups>) => Effect.Effect<A, E>,
): Promise<A> => {
  const request = renderRequest()
  return Effect.runPromise(reading(api, read, request), { signal: request.signal })
}

/**
 * A read of a page drawn ahead: made only if the page's server entry decides by
 * its answer. Otherwise it is only known what would have been read.
 */
class Unread<A> implements Promise<A> {
  readonly planned: ReadAhead | undefined
  private readonly make: () => Promise<A>
  private made: Promise<A> | undefined
  constructor(make: () => Promise<A>, planned: ReadAhead | undefined) {
    this.make = make
    this.planned = planned
  }
  private get answer(): Promise<A> {
    return (this.made ??= this.make())
  }
  get [Symbol.toStringTag]() {
    return 'Unread'
  }
  // oxlint-disable-next-line unicorn/no-thenable -- it is a promise, begun when it is waited for
  then<B = A, C = never>(
    answered?: ((value: A) => B | PromiseLike<B>) | null,
    failed?: ((reason: unknown) => C | PromiseLike<C>) | null,
  ): Promise<B | C> {
    return this.answer.then(answered, failed)
  }
  catch<C = never>(failed?: ((reason: unknown) => C | PromiseLike<C>) | null): Promise<A | C> {
    return this.answer.catch(failed)
  }
  finally(done?: (() => void) | null): Promise<A> {
    return this.answer.finally(done)
  }
}

/** makes a read, or for a page drawn ahead keeps it until its answer is waited for */
export const readWhenDrawn = <A>(
  make: () => Promise<A>,
  planned: () => ReadAhead | undefined,
): Promise<A> => (drawnAhead() === undefined ? make() : new Unread(make, planned()))

/** what a read of a page drawn ahead would have been, where the browser can make it by name */
export const plannedOf = (exit: Promise<unknown>): ReadAhead | undefined =>
  exit instanceof Unread ? exit.planned : undefined

/**
 * Whether a read is one call whose answer is held as it came, under the name of
 * that call. The browser is told a name and nothing else, so of anything else -
 * a list put together from its pages, an answer made into another - it would hold
 * the wrong thing: the page reads that for itself.
 */
const namesItself = (read: (client: never) => unknown, key: QueryKey): boolean => {
  const answer = Effect.succeed(undefined)
  let called: QueryKey | undefined
  const client = new Proxy(
    {},
    {
      get: (_, group) =>
        new Proxy(
          {},
          {
            get: (__, endpoint) => (input?: unknown) => {
              called = queryKeyOf(String(group), String(endpoint), input)
              return answer
            },
          },
        ),
    },
  )
  try {
    return read(client as never) === answer && hashKey(called ?? []) === hashKey(key)
  } catch {
    return false
  }
}

const planOf = (
  read: (client: never) => unknown,
  { key, first }: { readonly key?: QueryKey; readonly first?: { readonly from?: unknown } },
): ReadAhead | undefined => {
  if (key === undefined) return undefined
  if (first !== undefined) return { key, first }
  return namesItself(read, key) ? { key } : undefined
}

/**
 * The same read, ended as what it was: its answer; a failure the contract
 * names or the network gave; a defect; or cancelled with the reader. For a
 * render that answers each differently, rather than take whatever the
 * squashed rejection of `readApi` happens to hold for one of them.
 */
export const readApiExit = <ApiId extends string, Groups extends HttpApiGroup.Constraint, A, E>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  read: (client: HttpApiClient.Client<Groups>) => Effect.Effect<A, E>,
  options: {
    /**
     * The key the page reads this under (@qualy/web-runtime/query-key):
     * named, the read is made once for the whole request, and every part of
     * the document that asks with the same key is handed the same answer.
     */
    readonly key?: QueryKey
    /**
     * Where the answer is held as the first of a list the page reads one page
     * after another, what that page begins at; the key then ends in the name the
     * page adds to it.
     */
    readonly first?: { readonly from?: unknown }
  } = {},
): Promise<Exit.Exit<A, E | HttpClientError.HttpClientError | Schema.SchemaError>> => {
  type Read = Promise<Exit.Exit<A, E | HttpClientError.HttpClientError | Schema.SchemaError>>
  const request = renderRequest()
  const run = async () => {
    let sent = false
    const exit = (await Effect.runPromiseExit(
      reading(api, read, request, () => {
        sent = true
      }),
      { signal: request.signal },
    )) as Awaited<Read>
    // a schema failure before anything went out is the request that could
    // not be written, not an answer that would not decode
    return Exit.isFailure(exit) && !sent && refusedToEncode(exit.cause)
      ? (Exit.fail(unformable) as unknown as Awaited<Read>)
      : exit
  }
  if (options.key === undefined || request.reads === undefined) return run()
  const hash = hashKey(options.key)
  const made = request.reads.get(hash)
  if (made !== undefined) return made as Read
  const making = readWhenDrawn(run, () => planOf(read, options))
  request.reads.set(hash, making)
  return making
}

const loaderOf = (surface: BrowserSurface): SurfaceLoader | undefined => {
  const tables = renderRequest().surfaces
  return surface.kind === 'page'
    ? tables.pageComponents[surface.id]
    : surface.kind === 'layout'
      ? tables.layoutComponents[surface.id]
      : surface.kind === 'login'
        ? tables.loginComponents[surface.id]
        : tables.slotComponents[surface.slot]?.[surface.id]
}

/**
 * The implementation of one surface, as the browser will be handed it: a
 * reference to its client module, or nothing when this build carries none.
 */
export const loadSurface = async (
  surface: BrowserSurface,
): Promise<ComponentType<any> | undefined> => {
  const load = loaderOf(surface)
  if (load === undefined) return undefined
  drawnAhead()?.surfaces.add(surfaceLabel(surface))
  return (await load()).default
}

/**
 * The routes an open page asked to have drawn, by their ids; nothing where it
 * is everything, as for a new document. React Router names them in the
 * request where some of the page stands as it is
 * (@qualy/web-runtime/revalidation).
 */
export const routesAsked = (): ReadonlySet<string> | undefined => {
  const asked = renderRequest().url.searchParams.get('_routes')
  return asked === null ? undefined : new Set(asked.split(','))
}

/** what a surface reads before its first paint, when its server entry says */
export const loadPrefetch = async (
  surface: BrowserSurface,
): Promise<SurfacePrefetch | undefined> => {
  const load = loaderOf(surface)
  return load === undefined ? undefined : (await load()).prefetch
}
