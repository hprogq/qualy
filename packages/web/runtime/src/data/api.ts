import { Context, Effect, identity, type Schema } from 'effect'
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  type HttpClientResponse,
} from 'effect/http'
import {
  HttpApiClient,
  type HttpApi,
  type HttpApiEndpoint,
  type HttpApiGroup,
  type HttpApiSchema,
} from 'effect/http-api'
import {
  QUALY_ACTIVITY_HEADER,
  QUALY_IDENTITY_HEADER,
  QUALY_LOCALE_HEADER,
  QUALY_REQUEST_ID_HEADER,
} from '@qualy/api-kit'
import { apiRouteTemplates } from '@qualy/api-kit/local'
import { registerApiRoutes } from '@qualy/browser-observability/api-routes'
import {
  QUALY_CLIENT_PROTOCOL_HEADER,
  QUALY_CLIENT_RELEASE_HEADER,
  QUALY_CLIENT_UNSUPPORTED_HEADER,
  isClientUnsupportedReason,
  type ClientUnsupportedReason,
} from '@qualy/release-contract'
import { inBackground } from '../activity.ts'
import { documentIdentity, ExpectedIdentity } from '../session/document-identity.ts'
import { ResponseReference } from '../feedback/problem-reference.ts'

// A client is derived from an api DEFINITION, and every plugin holds its own:
// the global aggregate this module used to wrap was the last generated
// artifact in the repository, and the only consumer that genuinely needs
// "every endpoint at once" is nobody. A plugin builds a client over exactly
// the groups it calls - its own, plus any neighbour contract it imports -
// and the group identifier keys stay globally unique, so query caches from
// different plugin clients can never collide.

/**
 * The browser does not announce a trace it will never tell.
 *
 * Effect's client tracing creates an `http.client` span per request and, with
 * `TracerPropagationEnabled` at its default, writes it into `traceparent` and
 * `b3` headers. Browser telemetry is deliberately not installed (no RUM, no
 * exporter), so that span is never reported anywhere - and a server that
 * honors the header then records every browser request as the child of a
 * parent no backend will ever receive: Tempo renders `<root span not yet
 * received>`, and an APM sees orphan traces. Creating a span, propagating it
 * and exporting it come as a set; with export absent, propagation is switched
 * off HERE, on the browser client only. The server keeps honoring inbound
 * `traceparent` from callers that do export (a proxy, a worker, a future
 * browser RUM - re-enable this then, and the client span becomes a legitimate
 * remote parent).
 */
const withoutTracePropagation = HttpClient.transformResponse(
  Effect.provideService(HttpClient.TracerPropagationEnabled, false),
)

/** who the browser says it is: the release it runs and the protocol generation it speaks */
export interface ClientIdentity {
  readonly releaseId: string
  readonly clientProtocol: number
}

export interface TransportOptions {
  /** named on every request, here and nowhere else; a harness may leave it out */
  readonly identity?: ClientIdentity
  /** the server has refused this page's protocol: the release coordinator's to hear */
  readonly onClientUnsupported?: (reason: ClientUnsupportedReason) => void
  /** This client checks the session on its own, even just after an input. */
  readonly background?: boolean
}

/**
 * The browser's identity on every request, and the server's verdict on it.
 *
 * Put on the transport rather than by any page: every typed client goes
 * through here, so no plugin names the headers, and a refusal - 409 with
 * the header the contract names - is read off the raw response before the
 * typed decoding sees it. The request itself goes on to fail the way it
 * would have; the refusal is an infrastructure signal, not a domain error
 * for every plugin's union to carry.
 */
/**
 * The page's fetch, looked up at every call rather than once.
 *
 * The fetch client reads its `Fetch` reference, whose default is
 * `globalThis.fetch` - evaluated at the first request and then kept for the
 * life of the page (effect/Context.ts, getDefaultValue). Anything that wraps
 * `window.fetch` later is never called: the rum sdk loads after the page
 * boots, so it measured none of this product's api calls while they all went
 * to the fetch as it stood at the first one. Only where nobody provided a
 * fetch of their own - a harness's is theirs to keep.
 *
 * And with the address as a string. The client hands fetch a `URL`, which
 * fetch accepts but a wrapper need not: the rum sdk's reads the address as
 * `typeof input === 'string' ? input : input.url` - right for a string or a
 * Request, `undefined` for a URL - so every call was forwarded untouched and
 * recorded with no address, and the api policy dropped all of them.
 */
const currentFetch: typeof globalThis.fetch = (input, init) =>
  globalThis.fetch(input instanceof URL ? input.href : input, init)

const throughCurrentFetch = <E, R>(
  client: HttpClient.HttpClient.With<E, R>,
): HttpClient.HttpClient.With<E, R> =>
  HttpClient.transform(client, (effect) =>
    Effect.withFiber((fiber) =>
      fiber.getRef(FetchHttpClient.Fetch) === Context.get(Context.empty(), FetchHttpClient.Fetch)
        ? Effect.provideService(effect, FetchHttpClient.Fetch, currentFetch)
        : effect,
    ),
  )

const withIdentity = (options: TransportOptions) => {
  const named =
    options.identity === undefined
      ? identity
      : HttpClient.mapRequest(
          HttpClientRequest.setHeaders({
            [QUALY_CLIENT_RELEASE_HEADER]: options.identity.releaseId,
            [QUALY_CLIENT_PROTOCOL_HEADER]: String(options.identity.clientProtocol),
          }),
        )
  const heard = options.onClientUnsupported
  const judged =
    heard === undefined
      ? identity
      : HttpClient.tap((response) =>
          Effect.sync(() => {
            if (response.status !== 409) return
            const said = response.headers[QUALY_CLIENT_UNSUPPORTED_HEADER]
            if (said === undefined) return
            // The header's PRESENCE is the fact: this server will not talk to
            // this page. Its value says which of three it was, and a value
            // this page does not know is a server newer than the page - still
            // a refusal, reported under the oldest of the names rather than
            // ignored, since ignoring it leaves the reader with api errors
            // and no way to understand them.
            heard(isClientUnsupportedReason(said) ? said : 'protocol')
          }),
        )
  return <E, R>(client: HttpClient.HttpClient.With<E, R>): HttpClient.HttpClient.With<E, R> => {
    const network = withoutTracePropagation(throughCurrentFetch(client))
    return referenced(
      judged(
        named(markedIdentity(markedLocale(options.background ? network : markedActivity(network)))),
      ),
    )
  }
}

/**
 * The request id of a response that refused, left where the call that made
 * it can file it against its failure (feedback/problem-reference.ts).
 */
const referenced = HttpClient.tap((response) =>
  Effect.gen(function* () {
    const box = yield* ResponseReference
    if (box === undefined || response.status < 400) return
    const id = response.headers[QUALY_REQUEST_ID_HEADER]
    if (id !== undefined && id !== '') box.id = id
  }),
)

/**
 * Whose the page is, on every request (docs/adr/0013-document-identity.md):
 * the identity the call was started as, or the page's own as it goes out.
 * Nothing before the page has taken its first manifest - the only question it
 * asks then is who is signed in, which is never refused for the answer.
 */
const markedIdentity = HttpClient.mapRequestEffect((request) =>
  Effect.gen(function* () {
    const identity = (yield* ExpectedIdentity) ?? documentIdentity()
    return identity === undefined
      ? request
      : HttpClientRequest.setHeader(request, QUALY_IDENTITY_HEADER, identity)
  }),
)

/**
 * The language the page is written in, on every request: what the server
 * writes an answer this page shows in. The page's own mark, not the
 * browser's settings - a page keeps one language from the moment it opens.
 */
const markedLocale = HttpClient.mapRequest((request) => {
  // read through globalThis: this module is also typechecked, and run, where
  // there is no document
  const root = (
    globalThis as {
      document?: { documentElement: { dataset: Record<string, string | undefined> } }
    }
  ).document?.documentElement
  const locale = root?.dataset['locale']
  return locale === undefined
    ? request
    : HttpClientRequest.setHeader(request, QUALY_LOCALE_HEADER, locale)
})

/**
 * A request the reader made just now, said so.
 *
 * Decided as each request goes out, not when the client is built: the same
 * query is the reader's when a click mounts it and the page's own when a poll
 * repeats it an hour later. The server serves both and counts only the
 * reader's as use of the session.
 */
const markedActivity = HttpClient.mapRequest((request) =>
  inBackground() ? request : HttpClientRequest.setHeader(request, QUALY_ACTIVITY_HEADER, '1'),
)

/**
 * A client for one api definition.
 *
 * `baseUrl` is an ORIGIN, not a mount point. The mount lives in the
 * definition already - `Api.local` applies the prefix - so every declared
 * path is the full path. Omitting it entirely is the browser case: the paths
 * are absolute and same-origin, so fetch resolves them against the page.
 */
/**
 * The refusals no endpoint declares, given back their own names.
 *
 * Three answers under `/api` are the pipeline's rather than a handler's: a
 * request that did not come from this application, a route this build no
 * longer has, and a dependency of the server's that is unavailable. They
 * carry the same tagged shape as every other error here, but no endpoint
 * lists them - so the typed client has no decoder for them and falls through
 * to its own transport error. The reader was then told "something went
 * wrong" for the answers whose whole point is to say what to do next, and
 * the sentences written for them could never be reached.
 *
 * The client falls through two ways (repos/effect/packages/effect/src/
 * http-api/HttpApiClient.ts): with a `DecodeError` when the endpoint
 * declares nothing for the status, and with a `StatusCodeError` when it
 * declares errors of its own there and the body is none of them - an
 * endpoint with its own 503 (a mail that could not be sent, a sandbox that
 * is busy) meeting the pipeline's. Either way the answer is not the
 * endpoint's, and under this mount what is left to answer with that status
 * is the pipeline, or for a 503 a proxy in front of it. So the status
 * decides, not the body: a proxy's 503 has no tagged body at all, and is
 * the same news for the reader.
 */
const PIPELINE_REFUSALS: Record<number, string> = {
  403: 'REQUEST_ORIGIN_REFUSED',
  404: 'API_ROUTE_NOT_FOUND',
  // a dependency of the server's was down or saturated. Not when the answer
  // says the server itself is between processes (`x-qualy-state`): the
  // page waits that one out, and it can only tell by the response the
  // failure still carries
  503: 'SERVICE_UNAVAILABLE',
}

/** the server's own answer while it is starting or being replaced, which the page waits out */
const betweenProcesses = (response: HttpClientResponse.HttpClientResponse): boolean =>
  response.headers['x-qualy-state'] !== undefined

type FellThrough = {
  readonly _tag: 'HttpClientError'
  readonly reason: {
    readonly _tag: string
    readonly response: HttpClientResponse.HttpClientResponse
  }
}

/** the two ways the typed client gives up on a response it has no declared error for */
const FELL_THROUGH = new Set<unknown>(['DecodeError', 'StatusCodeError'])

const fellThrough = (error: unknown): error is FellThrough =>
  (error as { _tag?: unknown } | null)?._tag === 'HttpClientError' &&
  FELL_THROUGH.has((error as { reason?: { _tag?: unknown } }).reason?._tag) &&
  (error as { reason: { response?: unknown } }).reason.response !== undefined

const pipelineRefusals = (
  effect: Effect.Effect<unknown, unknown, unknown>,
): Effect.Effect<unknown, unknown, unknown> =>
  Effect.catch(effect, (error) => {
    if (!fellThrough(error) || betweenProcesses(error.reason.response)) return Effect.fail(error)
    const code = PIPELINE_REFUSALS[error.reason.response.status]
    // the english a server sends for clients that do not localize is the
    // last thing between an untranslated code and "something went wrong",
    // and there is none to carry here - the code is the whole message, and
    // every locale has a sentence for it
    return code === undefined ? Effect.fail(error) : Effect.fail({ _tag: code })
  })

export const clientFor = <ApiId extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  baseUrl?: string,
  options: TransportOptions = {},
) => {
  // What the reporting platform will be allowed to call this traffic.
  //
  // Here because this is the one place every typed client is built, and
  // because the answer has to exist before the first request rather than be
  // guessed from its address afterwards. A path carries the row; only the
  // declaration knows which segment that is. The port on the other side takes
  // strings and has never heard of Effect.
  //
  // The leaf subpath, not the package: the port's other exports read `window`
  // and `location`, and this module is also compiled by the node program that
  // drives the api contract tests. The registry itself is pure string work,
  // which is why it can be reached that way at all.
  registerApiRoutes(apiRouteTemplates(api))
  return HttpApiClient.make(api, {
    ...(baseUrl === undefined ? {} : { baseUrl }),
    transformClient: withIdentity(options),
    transformResponse: pipelineRefusals,
  }).pipe(Effect.provide(FetchHttpClient.layer))
}

/**
 * The services an endpoint's decoded-only call needs: what its request parts
 * encode with and what its success and error decode with.
 *
 * The same union upstream's (private) `MethodReturn` puts in the service
 * channel, minus the services of a streaming payload, which no endpoint here
 * declares. It is spelled out because it can no longer be read off the
 * method: since effect 4.0.6 each generated method is also generic over those
 * payload services, and a type read off a generic method fills them with
 * `unknown`, which would make every call require "unknown". Success decoding
 * follows upstream's `SuccessDecodingServices` in http-api/HttpApiClient.ts.
 */
type SuccessServices<S> =
  S extends HttpApiSchema.StreamSse<infer Events, infer Failure, infer _Value>
    ? Events['DecodingServices'] | Failure['DecodingServices']
    : S extends HttpApiSchema.StreamUint8Array
      ? never
      : S extends HttpApiSchema.StreamNdjson<infer Item>
        ? Item['DecodingServices']
        : S extends Schema.Constraint
          ? S['DecodingServices']
          : never

type ServicesOf<Endpoint> = Endpoint extends HttpApiEndpoint.ConstraintRequest
  ?
      | Endpoint['~Params']['EncodingServices']
      | Endpoint['~Query']['EncodingServices']
      | Endpoint['~Payload']['EncodingServices']
      | Endpoint['~Headers']['EncodingServices']
      | SuccessServices<Endpoint['~Success']>
      | Endpoint['~Error']['DecodingServices']
  : never

/**
 * A generated client method as this product calls it: decoded values only.
 *
 * Each generated method is generic over a response mode - the decoded value,
 * the raw response, or both - and a type read off the method (`ReturnType`,
 * `infer`) widens that mode to all three, so every derived type would carry
 * the two shapes nobody here asks for. No caller passes `responseMode`, so
 * what runs is always the decoded-only call; this states that at the one
 * boundary every client is typed through, rather than at each place a
 * screen names a result. The error channel is taken as it is (upstream
 * narrows it only for `response-only`, so the widened method already has the
 * decoded-only one); the service channel comes from the endpoint, above.
 */
type DecodedOnly<Method, Endpoint> = Method extends (
  request: infer Request,
) => Effect.Effect<infer A, infer E, infer _R>
  ? (
      request: Request extends { readonly responseMode?: unknown }
        ? Omit<Request, 'responseMode'>
        : Request,
    ) => Effect.Effect<
      Exclude<
        A,
        | HttpApiClient.Client.Response<unknown, 'response-only'>
        | HttpApiClient.Client.Response<unknown, 'decoded-and-response'>
      >,
      E,
      ServicesOf<Endpoint>
    >
  : Method

/** the endpoint a client's group and method name stand for */
type EndpointAt<Api extends HttpApi.Constraint, Group, Name> =
  Api extends HttpApi.HttpApi<infer _Id, infer Groups>
    ? Extract<
        HttpApiGroup.Endpoints<Extract<Groups, { readonly identifier: Group }>>,
        { readonly identifier: Name }
      >
    : never

/** the typed client an api definition derives to, as this product calls it */
export type ClientOf<Api extends HttpApi.Constraint> = {
  readonly [Group in keyof HttpApiClient.ForApi<Api>]: {
    readonly [Endpoint in keyof HttpApiClient.ForApi<Api>[Group]]: DecodedOnly<
      HttpApiClient.ForApi<Api>[Group][Endpoint],
      EndpointAt<Api, Group, Endpoint>
    >
  }
}

/**
 * What one endpoint answers with.
 *
 * A screen that renders a row should be typed from the api that produced it,
 * not from a hand-written copy: `RoleEditor` took the oRPC DTO and kept
 * compiling after the api's own shape moved, because the two happened to
 * agree.
 */
export type ApiResult<
  Api extends HttpApi.Constraint,
  Group extends keyof ClientOf<Api>,
  Endpoint extends keyof ClientOf<Api>[Group],
> = ClientOf<Api>[Group][Endpoint] extends (...args: never[]) => Effect.Effect<infer A, unknown>
  ? A
  : never

/** The declared endpoint and transport failures, preserved through the client. */
export type ApiError<
  Api extends HttpApi.Constraint,
  Group extends keyof ClientOf<Api>,
  Endpoint extends keyof ClientOf<Api>[Group],
> = ClientOf<Api>[Group][Endpoint] extends (...args: never[]) => Effect.Effect<unknown, infer E>
  ? E
  : never
