import { Cause, Clock, Context, Data, Effect, Exit, Layer, Metric, Option, Tracer } from 'effect'
import {
  HttpEffect,
  HttpMiddleware,
  HttpServerError,
  HttpServerRequest,
  HttpServerResponse,
  HttpTraceContext,
} from 'effect/http'
import { randomUUID } from 'node:crypto'
import { BlockList, isIP } from 'node:net'
import { addressedAt, type Addressed, type Addresses } from './address.ts'

// The identity of one request, decided once at the edge.
//
// Everything that later wants to say "which request was this" - the access
// log today, audit events and sign-in records tomorrow - reads the same
// value instead of re-deriving it from headers, because the two derivations
// that matter are easy to get wrong twice: the client address must not trust
// a forwarded header the deployment's own proxy did not write, and the trace
// id must be the one the server span actually runs under.
//
// Its own subpath for the same reason ./node has one: the kit's root reaches
// the browser, and nothing here belongs in a bundle.

export interface RequestContextShape {
  /** minted per request; nothing upstream is trusted to supply it */
  readonly requestId: string
  /** resolved through the trusted-proxy policy; undefined when unknowable */
  readonly clientIp: string | undefined
  readonly userAgent: string | undefined
  /**
   * The id of the server span this request runs under.
   *
   * The platform opens that span unconditionally (HttpEffect.toHandled wraps
   * every request in HttpMiddleware.tracer) and inherits an incoming
   * `traceparent`, so this is real before any telemetry backend exists.
   * Undefined only when tracing is turned off.
   */
  readonly traceId: string | undefined
  /**
   * The session this request turned out to belong to.
   *
   * A slot rather than a field, because the context is created before any
   * cookie is resolved: whoever resolves the session binds it, and readers
   * later in the same request see it. Undefined until then, and forever on
   * anonymous requests.
   */
  readonly sessionId: string | undefined
  readonly bindSession: (sessionId: string) => Effect.Effect<void>
  /**
   * The host this request was addressed to, as the browser saw it: the
   * forwarded host when a trusted proxy wrote it, the Host header
   * otherwise.
   */
  readonly publicHost: string | undefined
  /**
   * Which institution that address is one of (`./address.ts`), known before
   * anybody is asked who they are, and whether or not there is one of that
   * name.
   */
  readonly addressed: Addressed
  /**
   * The origin this request was addressed to, scheme included, through the
   * same policy. What an Origin header has to equal.
   */
  readonly publicOrigin: string | undefined
  /**
   * What the access log should call this request, when the address itself
   * is not safe to write down.
   *
   * A slot like the session, and declared by the door that knows: the local
   * upload ticket IS the credential to write those bytes, and it travels as
   * a path segment, so a line naming the concrete address hands a live
   * credential to every pipeline that reads the logs. Whoever owns such a
   * door binds the name their requests should be logged under; everything
   * else is logged at its own address, which is what an operator wants.
   *
   * Not taken from the router: `RouteContext` exists only inside a matched
   * route, and the enclosing request restores the fiber context on the way
   * out, so nothing around the router can read it. The span carries the
   * same value under `http.route`, but only when a real tracer is installed
   * AND the span is sampled (repos/effect/packages/effect/src/
   * http/HttpRouter.ts:223-227), which is no basis for a redaction.
   */
  readonly endpoint: string | undefined
  readonly bindEndpoint: (name: string) => Effect.Effect<void>
}

export class RequestContext extends Context.Service<RequestContext, RequestContextShape>()(
  '@qualy/api-kit/RequestContext',
) {}

/**
 * The context of the current request, if there is one.
 *
 * Deliberately optional at the read site: a handler cannot carry the service
 * in its requirements (`HttpRouter.Provided` is a closed set, so the group
 * layer would demand it at build time), and the callers that matter - an
 * audit writer, a session store - also run from jobs and the CLI, where
 * "there is no request" is an answer, not an error.
 */
export const currentRequestContext: Effect.Effect<Option.Option<RequestContextShape>> =
  Effect.serviceOption(RequestContext)

/**
 * Says what the access log should call this request instead of its address.
 *
 * For a door whose address carries a credential. Silently does nothing
 * outside a request, like its sibling below: the same handler runs from the
 * CLI and from tests, where there is no line to name.
 */
export const nameEndpoint = Effect.fn('RequestContext.nameEndpoint')(function* (name: string) {
  const context = yield* Effect.serviceOption(RequestContext)
  if (Option.isSome(context)) yield* context.value.bindEndpoint(name)
})

/** binds the resolved session onto the current request, if there is one */
export const bindSessionId = Effect.fn('RequestContext.bindSessionId')(function* (
  sessionId: string,
) {
  const context = yield* Effect.serviceOption(RequestContext)
  if (Option.isSome(context)) yield* context.value.bindSession(sessionId)
})

// --- client address ---

/**
 * One address out of the junk the wire delivers: ports stripped, brackets
 * unwrapped, the v4-mapped-in-v6 form Node reports for plain IPv4 sockets
 * unmapped. Undefined for anything that is not an address, because a value
 * that only looks like one poisons every equality check downstream.
 */
export const normalizeIp = (raw: string | undefined): string | undefined => {
  if (raw === undefined) return undefined
  let value = raw.trim()
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value)
  if (bracketed) value = bracketed[1]!
  else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(value)) value = value.slice(0, value.indexOf(':'))
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value)
  if (mapped) value = mapped[1]!
  return isIP(value) === 0 ? undefined : value
}

/** whether an address belongs to the deployment's own proxy tier */
export type TrustedProxies = (ip: string) => boolean

/**
 * A matcher over the configured proxy addresses.
 *
 * Entries are single addresses or CIDR blocks. An entry that parses as
 * neither throws HERE, at configuration time: a proxy list that silently
 * matches nothing downgrades every client address to the proxy's own, which
 * looks like working until someone reads the log.
 */
export const trustedProxies = (entries: readonly string[]): TrustedProxies => {
  if (entries.length === 0) return () => false
  const list = new BlockList()
  for (const entry of entries) {
    const slash = entry.indexOf('/')
    if (slash === -1) {
      const address = normalizeIp(entry)
      if (address === undefined) throw new Error(`invalid trusted proxy entry: "${entry}"`)
      list.addAddress(address, isIP(address) === 4 ? 'ipv4' : 'ipv6')
      continue
    }
    const address = normalizeIp(entry.slice(0, slash))
    const prefix = Number(entry.slice(slash + 1))
    const family = address === undefined ? 0 : isIP(address)
    const width = family === 4 ? 32 : 128
    if (address === undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > width) {
      throw new Error(`invalid trusted proxy entry: "${entry}"`)
    }
    list.addSubnet(address, prefix, family === 4 ? 'ipv4' : 'ipv6')
  }
  return (ip) => list.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6')
}

/**
 * The address of the client, through however many trusted proxies stand
 * before it.
 *
 * The socket address is the only fact this process observed itself, so it is
 * the anchor: an untrusted socket peer IS the client and its forwarded
 * header is ignored, because that header costs an attacker one line to
 * fabricate. Only when the peer is a trusted proxy is `x-forwarded-for`
 * read, right to left, skipping further trusted hops; the first address a
 * trusted proxy vouches for wins. A chain that never leaves the trusted set
 * is internal traffic and answers with its leftmost address.
 */
/**
 * A trace id worth recording, which is not the same as one worth tracing with.
 *
 * This value can come from the CLIENT. The w3c `traceparent` decoder validates
 * what it accepts, but the b3 and x-b3 decoders check neither length nor
 * charset, and the span adopts the parent id verbatim - so a request carrying
 * `x-b3-traceid: <36 characters>` produced a 36-character id here.
 *
 * Every sink storing it declares `varchar(32)`, so that id reached a column
 * two characters too narrow, postgres raised 22001, and the defect aborted the
 * surrounding transaction: an otherwise successful sign-in answered 500 with
 * its session rolled back, because of a header. Checked once at the boundary
 * rather than clipped at each write, which is the same shape the client
 * address beside it already has. `'noop'` is the disabled tracer's sentinel
 * and fails this too, which is the answer it wanted anyway.
 */
const traceIdOf = (id: string): string | undefined => (/^[0-9a-f]{32}$/i.test(id) ? id : undefined)

/** the longest user agent kept; a real one is a few hundred characters at most */
const USER_AGENT_MAX_LENGTH = 512

/**
 * The client's user agent, cut to a length worth keeping.
 *
 * Also from the CLIENT, and written beside every session, sign-in and audit
 * event, anonymous failed sign-ins included: uncut, a header could be most of
 * the server's header limit, stored on every attempt and shown back on
 * somebody's device list. Cut once here, for every sink.
 */
const userAgentOf = (value: string | undefined): string | undefined =>
  value === undefined ? undefined : value.slice(0, USER_AGENT_MAX_LENGTH)

export const clientAddressOf = (
  remoteAddress: string | undefined,
  forwardedFor: string | undefined,
  trusted: TrustedProxies,
): string | undefined => {
  const remote = normalizeIp(remoteAddress)
  if (remote === undefined || !trusted(remote)) return remote
  const chain = (forwardedFor ?? '').split(',').map((part) => part.trim())
  for (let at = chain.length - 1; at >= 0; at--) {
    if (chain[at] === '') continue
    const hop = normalizeIp(chain[at])
    // a forged or mangled entry ends the walk: what stands beyond it is
    // whatever the forger chose, and unknown beats attacker-chosen
    if (hop === undefined) return undefined
    if (!trusted(hop)) return hop
  }
  return normalizeIp(chain[0]) ?? remote
}

/**
 * The host the client addressed, through the same trust policy as the
 * client address: a forwarded host is read only when the socket peer is a
 * trusted proxy, and only its first entry; everything else answers with
 * the Host header, which is what the browser itself sent. Undefined when a
 * request carries neither, which no browser request does.
 */
/** the two facts of a request the host policy reads; a server request is one, and a test can spell one */
export interface AddressedRequest {
  readonly headers: { readonly [name: string]: string }
  readonly remoteAddress?: Option.Option<string> | undefined
}

export const publicHostOf = (
  request: AddressedRequest,
  trusted: TrustedProxies,
): string | undefined => {
  const peer = normalizeIp(Option.getOrUndefined(request.remoteAddress ?? Option.none()))
  const forwarded = request.headers['x-forwarded-host']
  if (peer !== undefined && trusted(peer) && forwarded !== undefined) {
    const first = forwarded.split(',')[0]!.trim()
    if (first !== '') return first
  }
  return request.headers['host']
}

// --- the middleware ---

/**
 * Serve middleware that renames the request's server span to its route
 * template - `GET /iam/users/:userId` - once the router has matched.
 *
 * The platform names the span before routing (`http.server GET`), because at
 * creation time the only fact it has is the method: the raw URL would put an
 * id in every span name. The router records the matched template as the
 * `http.route` attribute (HttpRouter.ts:220-223 in the vendored source) but
 * cannot rename - `Tracer.Span` declares no rename operation. Both span
 * implementations this process can run under carry `name` as a writable
 * runtime property that is only read after the span ends (the OTLP tracer's
 * span object assigns it via Object.assign and serializes at export,
 * OtlpTracer.ts; the native span assigns a class field, Tracer.ts
 * NativeSpan), and this exit hook runs before the platform tracer's own end
 * hook, which wraps all serve middleware. The assignment below is the one
 * deviation from the declared interface; the suite pins the exported name so
 * an upgrade that changes either implementation fails a test instead of
 * silently reverting every span name to `http.server GET`.
 */
export const routeSpanNames = <A, E, R>(
  httpApp: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | HttpServerRequest.HttpServerRequest> =>
  Effect.withFiber((fiber) => {
    const span = Context.getOption(fiber.context, Tracer.ParentSpan)
    // the noop span cannot reach the rename: its attribute() discards, so
    // the http.route guard below never passes
    if (Option.isNone(span) || span.value._tag !== 'Span') return httpApp
    const request = Context.getUnsafe(fiber.context, HttpServerRequest.HttpServerRequest)
    const named = span.value
    return Effect.onExit(httpApp, () =>
      Effect.sync(() => {
        const route = named.attributes.get('http.route')
        if (typeof route === 'string') {
          ;(named as { name: string }).name = `${request.method} ${route}`
        }
      }),
    )
  })

/**
 * The RED metric for HTTP: one histogram whose count is the request rate,
 * whose status label separates the errors, and whose buckets are the
 * latency distribution - the OTel semconv metric, name, unit and buckets.
 *
 * Every label is low-cardinality by where it comes from: the method is
 * normalized against the semconv known set (anything else says `_OTHER`),
 * and the route is what the ROUTER already wrote onto the span
 * (`/things/:thingId`, never the raw URL). Rendered pages supply their
 * authorized template in a request-local slot instead, since the host's
 * wildcard is not the page and a noop span discards attributes. A request
 * no route matched carries no route label at all.
 *
 * The scheme is read from the request instead, and used to be read from the
 * span beside the route. It could never work: the tracer writes `url.scheme`
 * from inside its own `onExit`, on a scheduled task, and only for a sampled
 * span (repos/effect/packages/effect/src/http/HttpMiddleware.ts:208,
 * :224) - all of which happen after this recorder has already read it. So the
 * label was the `'http'` fallback on every data point, and behind a
 * TLS-terminating proxy the trace said https while the metric said http for
 * the same request. Derived here the same way the tracer derives it, which is
 * the only way the two can actually agree. An event stream is measured to the
 * moment it opens, not to the moment its reader leaves, because semconv asks
 * this metric to equal the server span's duration and that span ends there
 * (serverSpans says why).
 *
 * One deviation, by upstream constraint: semconv types
 * `http.response.status_code` as an int, but `Metric.AttributeSet` in
 * effect rc.111 is `Record<string, string>` - the digits are the same, and
 * the Prometheus path renders every label as a string regardless.
 */
const requestDuration = Metric.histogram('http.server.request.duration', {
  description: 'Duration of HTTP server requests.',
  boundaries: [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10],
})

const KNOWN_METHODS = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'DELETE',
  'CONNECT',
  'OPTIONS',
  'TRACE',
  'PATCH',
])

/**
 * Which scheme the browser used, decided the way the address is decided.
 *
 * `x-forwarded-proto` is only worth reading from a declared proxy; from
 * anybody else it is a label a client picked for its own request. Without a
 * trusted hop the answer is what the socket actually is, which for this
 * product is plain http behind whatever terminates TLS.
 */
export const publicSchemeOf = (
  request: AddressedRequest,
  trusted: TrustedProxies,
): 'https' | 'http' => {
  const remote = normalizeIp(Option.getOrUndefined(request.remoteAddress ?? Option.none()))
  if (remote === undefined || !trusted(remote)) return 'http'
  return request.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
}

/**
 * The origin the client addressed - that scheme and that host, through the
 * same trust policy - normalised the way a browser writes its Origin header.
 * Undefined when the request carries no host.
 */
export const publicOriginOf = (
  request: AddressedRequest,
  trusted: TrustedProxies,
): string | undefined => {
  const host = publicHostOf(request, trusted)
  if (host === undefined) return undefined
  try {
    return new URL(`${publicSchemeOf(request, trusted)}://${host}`).origin
  } catch {
    return undefined
  }
}

/** A successful HTTP response that starts a longer-lived connection. */
export interface EstablishedResponse {
  readonly status: number
  readonly protocol: 'sse' | 'websocket'
}

class RequestEstablishment extends Context.Service<
  RequestEstablishment,
  {
    readonly observe: (handler: (response: EstablishedResponse) => Effect.Effect<void>) => void
    readonly establish: (response: EstablishedResponse) => Effect.Effect<void>
  }
>()('@qualy/api-kit/RequestEstablishment') {}

/** Subscribe to the real establishment boundary, before running the handler. */
export const onResponseEstablished = Effect.fnUntraced(function* (
  handler: (response: EstablishedResponse) => Effect.Effect<void>,
) {
  const lifecycle = yield* Effect.serviceOption(RequestEstablishment)
  if (Option.isSome(lifecycle)) lifecycle.value.observe(handler)
})

/**
 * Keep connection work in its own linked INTERNAL trace. Node's upgrade effect
 * only allocates a Socket; its reader performs the actual WebSocket handshake.
 * Observing reader success therefore records 101 only after a real upgrade.
 * Session acquisition and cleanup run in the connection's own scope.
 *
 * The connection span ends at that same moment, as an event stream's server
 * span does: it measures opening the connection, not how long a page kept it.
 * A span held to the close made every latency figure of the service a figure
 * about how long people keep editors open. A connection that never upgrades
 * ends the span with the handler's exit; how a connection ended is the
 * access log's line. What the connection carries afterwards is the caller's
 * to trace or not - a span per message would make one trace as long as the
 * connection again - so the session's traffic should run untraced.
 */
export const webSocketSession = Effect.fnUntraced(function* <A, E, R>(
  use: (upgrade: HttpServerRequest.HttpServerRequest['upgrade']) => Effect.Effect<A, E, R>,
) {
  const request = yield* HttpServerRequest.HttpServerRequest
  const lifecycle = yield* Effect.serviceOption(RequestEstablishment)
  const parent = yield* Effect.serviceOption(Tracer.ParentSpan)
  const span = Option.isSome(parent) && parent.value._tag === 'Span' ? parent.value : undefined
  const route = span?.attributes.get('http.route')
  // Session acquisition and its finalizers belong to the connection trace too.
  // A finalizer registered under the HTTP parent would otherwise emit spans
  // minutes after that request ended, stretching the original APM trace again.
  return yield* Effect.useSpan(
    'websocket.connection',
    {
      root: true,
      kind: 'internal',
      links: span === undefined ? [] : [{ span, attributes: {} }],
      attributes: typeof route === 'string' ? { 'http.route': route } : {},
    },
    (connection) => {
      const established = Effect.flatMap(Clock.currentTimeNanos, (now) =>
        Effect.sync(() => {
          if (connection.status._tag !== 'Ended') connection.end(now, Exit.void)
        }),
      )
      const upgrade = Effect.map(request.upgrade, (socket) => ({
        ...socket,
        reader: Effect.tap(socket.reader, () =>
          Effect.andThen(
            established,
            Option.isSome(lifecycle)
              ? lifecycle.value.establish({ status: 101, protocol: 'websocket' })
              : Effect.void,
          ),
        ),
      }))
      return Effect.scoped(use(upgrade)).pipe(Effect.withParentSpan(connection))
    },
  )
})

/**
 * The server span of a request, opened here instead of by the platform.
 *
 * The platform's tracer writes the URL onto the span whole - `url.full` and
 * `url.query` - and writes it from its own exit hook, outside every serve
 * middleware (repos/effect/packages/effect/src/http/HttpMiddleware.ts,
 * the tracer), where nothing here can reach it. A query can be a credential:
 * a CAS ticket, an OAuth code and state, a flow's state all arrive in one.
 * The access log has never written a query for that reason, and this is the
 * same rule for traces, with no list of which routes carry secrets: no span
 * carries any query at all.
 *
 * So the platform's tracer is switched off (`platformTracerOff`, provided
 * where the server is built) and this opens the span it would have opened -
 * a server span, named by the method until routeSpanNames names it by the
 * route, continuing an inbound trace, with the method, the scheme and, on
 * the way out, the path and the status.
 *
 * The path is the same rule the access log follows: the route template when
 * a route matched, a sanitized path when none did. A path segment can
 * be a credential too - the local upload door's ticket is the whole
 * authority to write those bytes - and the concrete path went to the trace
 * backend for every upload while the access log had stopped writing it.
 * Written on the way out because the router names the template while it
 * dispatches, before which nothing here knows it.
 *
 * An event stream's span ends when the stream is established - its head on
 * the way out - not when the connection closes. A stream lasts as long as the
 * page that opened it, minutes where a request lasts milliseconds, and as one
 * span it made every latency figure of the service a figure about how long
 * people keep pages open. HTTP semantic conventions say nothing about when a
 * server span ends for a streaming response; the open proposal for streams
 * (open-telemetry/semantic-conventions#3703) is this one - end the span at
 * establishment, and model what the stream carries separately. The duration
 * metric is taken at the same moment, as semconv asks of the two.
 */
export const serverSpans = (options?: {
  readonly trustedProxies?: readonly string[] | undefined
}) => {
  const trusted = trustedProxies(options?.trustedProxies ?? [])
  return <A extends { readonly status: number }, E, R>(
    httpApp: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, Exclude<R, Tracer.ParentSpan> | HttpServerRequest.HttpServerRequest> =>
    Effect.withFiber((fiber) => {
      const request = Context.getUnsafe(fiber.context, HttpServerRequest.HttpServerRequest)
      const parent = Option.getOrUndefined(HttpTraceContext.fromHeaders(request.headers))
      return Effect.flatMap(
        Effect.makeSpan(`http.server ${request.method}`, {
          kind: 'server',
          ...(parent === undefined ? {} : { parent }),
          attributes: {
            'http.request.method': request.method,
            'url.scheme': publicSchemeOf(request, trusted),
          },
        }),
        (span) => {
          const writePath = () => {
            const route = span.attributes.get('http.route')
            if (typeof route === 'string')
              (span as { name: string }).name = `${request.method} ${route}`
            span.attribute(
              'url.path',
              typeof route === 'string' ? route : safeRequestPath(request.url),
            )
          }
          const observers: ((response: EstablishedResponse) => Effect.Effect<void>)[] = []
          let established = false
          const lifecycle: RequestEstablishment['Service'] = {
            observe: (handler) => observers.push(handler),
            establish: (response) =>
              Effect.suspend(() => {
                if (established) return Effect.void
                established = true
                return Effect.flatMap(Clock.currentTimeNanos, (now) =>
                  Effect.andThen(
                    Effect.sync(() => {
                      span.attribute('http.response.status_code', response.status)
                      writePath()
                      span.end(now, Exit.succeed(response))
                    }),
                    Effect.withParentSpan(
                      Effect.forEach(observers, (observe) => observe(response), { discard: true }),
                      span,
                    ),
                  ),
                )
              }),
          }
          HttpEffect.appendPreResponseHandlerUnsafe(fiber.context, (_request, response) =>
            isEventStream(response)
              ? Effect.as(
                  lifecycle.establish({ status: response.status, protocol: 'sse' }),
                  response,
                )
              : Effect.succeed(response),
          )
          return Effect.withParentSpan(httpApp, span).pipe(
            Effect.provideService(RequestEstablishment, lifecycle),
            Effect.tap((response) =>
              Effect.sync(() => {
                if (span.status._tag !== 'Ended')
                  span.attribute('http.response.status_code', response.status)
              }),
            ),
            Effect.onExit((exit) =>
              Effect.flatMap(Clock.currentTimeNanos, (now) =>
                Effect.sync(() => {
                  if (span.status._tag === 'Ended') return
                  writePath()
                  span.end(now, spanExitOf(exit, span, request.url))
                }),
              ),
            ),
          )
        },
      )
    })
}

/** a response whose body is an event stream, by the content type it carries */
const isEventStream = (response: HttpServerResponse.HttpServerResponse): boolean =>
  'contentType' in response.body &&
  (response.body.contentType ?? '').startsWith('text/event-stream')

/**
 * Whether a request ended because its client went away rather than because
 * anything here failed. One answer for the access log and the server span,
 * which disagreed: a request the log wrote at Debug as "client closed"
 * reached the trace backend as a red error whose message was the 499 the
 * platform answered with.
 *
 * The platform's cause does not keep one shape, so it is read reason by
 * reason: an interruption, the 499 the platform answers a client abort with
 * (carried as a defect or as a failure), or an interruption some layer
 * already turned into an error value (the websocket handler dies this way on
 * shutdown, where `hasInterruptsOnly` cannot see it) says the client left;
 * the response the platform carries out beside them says nothing either
 * way. Anything else is a fault of this process, and then it is not the
 * client's doing whatever else the cause holds.
 */
export const clientWentAway = (cause: Cause.Cause<unknown>): boolean => {
  let aborted = false
  for (const reason of cause.reasons) {
    if (reason._tag === 'Interrupt') {
      aborted = true
      continue
    }
    const value = reason._tag === 'Fail' ? reason.error : reason.defect
    if (HttpServerResponse.isHttpServerResponse(value)) {
      // the answer the platform carries out of a request, whatever it was;
      // a 499 is its answer to a client abort
      if (value.status === 499) aborted = true
      else if (reason._tag === 'Fail') return false
      continue
    }
    const materialized = Cause.prettyErrors(Cause.fromReasons([reason])).some(
      (error) => error.name === 'InterruptError' || error.name === 'InterruptCause',
    )
    // anything else is a fault of this process, and the span and the log
    // both owe it an error
    if (!materialized) return false
    aborted = true
  }
  return aborted
}

/**
 * The status a request ended with, one answer for the span and the RED
 * histogram: the response it was given; the 499 of a client that went away
 * before one was written; a 500 for anything else that left none. Two
 * answers let the trace go green while the metric still counted the same
 * disconnect as a server error.
 */
export const endedStatus = (exit: Exit.Exit<{ readonly status: number }, unknown>): number => {
  if (Exit.isSuccess(exit)) return exit.value.status
  const carried = exit.cause.reasons.some(
    (reason) => reason._tag === 'Die' && HttpServerResponse.isHttpServerResponse(reason.defect),
  )
  if (carried) return HttpServerError.causeResponseStripped(exit.cause)[0].status
  return clientWentAway(exit.cause) ? 499 : 500
}

/**
 * The exit a server span ends with, which is not always the request's own.
 *
 * A response that was already on its way comes back inside a failed exit
 * when the client hangs up while it is being written - an event stream's
 * every ending, when somebody leaves the page - and the upstream server
 * wants that exit as it is. The span wants the answer the client was given:
 * with the response taken out of the cause, nothing left means the request
 * went as it should, and it ends as that response. This is what the
 * platform's own tracer does, which this one replaced; without it every
 * event stream reached the trace backend as an error whose message was its
 * own 200.
 */
class RedactedUploadFailure extends Data.TaggedError('RedactedUploadFailure')<{
  readonly message: string
}> {}

const spanExitOf = <A, E>(
  exit: Exit.Exit<A, E>,
  span: { attribute(key: string, value: unknown): void },
  url: string,
): Exit.Exit<unknown, unknown> => {
  if (Exit.isSuccess(exit)) return exit
  // no response came back: a client gone before one was written is a 499,
  // not the 500 a failure would be, or the trace backend counts it as ours
  span.attribute('http.response.status_code', endedStatus(exit as Exit.Exit<never, unknown>))
  const [response, rest] = HttpServerError.causeResponseStripped(exit.cause)
  // a client that left is not this service failing: the span ends as the
  // answer it was last given, as the log and the histogram say it
  if (clientWentAway(exit.cause)) return Exit.succeed(response)
  // An HTTP error may embed the original address in its message and stack,
  // including for a route that never reached its handler.
  if (Option.isSome(rest) && safeRequestPath(url).endsWith('/:redacted')) {
    return Exit.fail(new RedactedUploadFailure({ message: 'request failed on an upload path' }))
  }
  return Option.isSome(rest) ? Exit.failCause(rest.value) : Exit.succeed(response)
}

/** A diagnostic path cannot carry query credentials or upload path credentials. */
export const safeRequestPath = (url: string): string => {
  const cut = url.search(/[?#]/)
  const address = cut === -1 ? url : url.slice(0, cut)
  let path = address
  if (!path.startsWith('/')) {
    try {
      path = new URL(address).pathname
    } catch {
      return '/'
    }
  }
  // The router matches decoded paths and collapses duplicate slashes. Do
  // the same before looking for an upload component, including encoded '/'.
  let decoded = path
  try {
    decoded = decodeURIComponent(path)
  } catch {
    // An invalid escape elsewhere must not prevent recognition of encoded
    // separators and the upload component before the credential.
    decoded = path
      .replace(/%2f/gi, '/')
      .split('/')
      .map((part) => {
        try {
          return decodeURIComponent(part)
        } catch {
          return part
        }
      })
      .join('/')
  }
  const segments = decoded.replace(/\/{2,}/g, '/').split('/')
  for (let i = 0; i < segments.length; i++) {
    if (/^(?:uploads?|contents)$/i.test(segments[i]!) && i + 1 < segments.length) {
      return `${segments.slice(0, i + 1).join('/')}/:redacted`
    }
  }
  return path
}

/** A matched Web route, owned by this request rather than by a sampled span. */
export class WebMetricRoute extends Context.Service<
  WebMetricRoute,
  {
    readonly set: (route: string, kind: 'document' | 'rsc') => void
  }
>()('@qualy/api-kit/WebMetricRoute') {}

/** the platform's own server span, which would write the query; see serverSpans */
export const platformTracerOff: Layer.Layer<never> = Layer.succeed(
  HttpMiddleware.TracerDisabledWhen,
)(() => true)

export const httpMetrics = (options?: {
  readonly trustedProxies?: readonly string[] | undefined
}) => {
  const trusted = trustedProxies(options?.trustedProxies ?? [])
  return <A extends { readonly status: number }, E, R>(
    httpApp: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R | HttpServerRequest.HttpServerRequest> =>
    Effect.withFiber((fiber) => {
      const request = Context.getUnsafe(fiber.context, HttpServerRequest.HttpServerRequest)
      const span = Option.getOrUndefined(Context.getOption(fiber.context, Tracer.ParentSpan))
      let webRoute: { readonly route: string; readonly kind: 'document' | 'rsc' } | undefined
      const started = performance.now()
      const record = (status: number) =>
        Effect.suspend(() => {
          const seconds = (performance.now() - started) / 1000
          const spanAttribute = (key: string): string | undefined => {
            const value =
              span !== undefined && span._tag === 'Span' ? span.attributes.get(key) : undefined
            return typeof value === 'string' ? value : undefined
          }
          const route = webRoute?.route ?? spanAttribute('http.route')
          const webKind = webRoute?.kind
          return Metric.update(
            Metric.withAttributes(requestDuration, {
              unit: 's',
              'http.request.method': KNOWN_METHODS.has(request.method) ? request.method : '_OTHER',
              // through the same trust policy every other forwarded header
              // here goes through: believed only from a declared proxy, so a
              // client cannot relabel its own request by sending the header
              'url.scheme': publicSchemeOf(request, trusted),
              'http.response.status_code': String(status),
              ...(route === undefined ? {} : { 'http.route': route }),
              ...(webKind === undefined ? {} : { 'qualy.web.request_kind': webKind }),
              // a server error is the condition semconv requires error.type
              // under; the status code is its stable low-cardinality form
              ...(status >= 500 ? { 'error.type': String(status) } : {}),
            }),
            seconds,
          )
        })
      let recorded = false
      return Effect.andThen(
        onResponseEstablished((response) => {
          recorded = true
          return record(response.status)
        }),
        Effect.onExit(
          Effect.provideService(httpApp, WebMetricRoute, {
            set: (route, kind) => {
              webRoute = { route, kind }
            },
          }),
          (exit) => (recorded ? Effect.void : record(endedStatus(exit))),
        ),
      )
    })
}

/**
 * Serve middleware that provides the `RequestContext` for everything
 * downstream.
 *
 * It has to sit inside the platform's tracer (which `HttpEffect.toHandled`
 * guarantees for any serve middleware) so the span it reads is the request's
 * own, and outside whatever wants to read the context - the host composes it
 * as the outermost of its own middleware.
 */
export const requestContext = (options?: {
  readonly trustedProxies?: readonly string[] | undefined
  /** how the deployment is reached; without it every address leads nowhere */
  readonly addresses?: Addresses | undefined
  /**
   * Say once, at Warn, that a proxy the setting does not name is forwarding
   * requests. Production turns it on; in development the Vite proxy on this
   * machine forwards every request and is meant to go unbelieved.
   */
  readonly warnUntrustedProxy?: boolean | undefined
}) => {
  const trusted = trustedProxies(options?.trustedProxies ?? [])
  // per middleware, which the host builds once per process
  let warned = options?.warnUntrustedProxy !== true
  return <A, E, R>(
    httpApp: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, Exclude<R, RequestContext> | HttpServerRequest.HttpServerRequest> =>
    Effect.withFiber((fiber) => {
      const request = Context.getUnsafe(fiber.context, HttpServerRequest.HttpServerRequest)
      const span = Context.getOption(fiber.context, Tracer.ParentSpan)
      let sessionId: string | undefined
      let endpoint: string | undefined
      const publicHost = publicHostOf(request, trusted)
      const addressed: Addressed =
        options?.addresses === undefined
          ? { kind: 'nowhere' }
          : addressedAt(options.addresses, publicHost)
      // on the trace, where a name nobody has costs nothing; never a metric's label
      if (addressed.kind === 'institution' && Option.isSome(span) && span.value._tag === 'Span')
        span.value.attribute('qualy.tenant', addressed.slug)
      const provided = Effect.provideService(httpApp, RequestContext, {
        requestId: randomUUID(),
        clientIp: clientAddressOf(
          Option.getOrUndefined(request.remoteAddress ?? Option.none()),
          request.headers['x-forwarded-for'],
          trusted,
        ),
        userAgent: userAgentOf(request.headers['user-agent']),
        publicHost,
        addressed,
        publicOrigin: publicOriginOf(request, trusted),
        // 'noop' is the disabled tracer's sentinel span
        // (repos/effect/packages/effect/src/internal/effect.ts:5645-5648),
        // not an id worth recording
        traceId: Option.match(span, {
          onNone: () => undefined,
          onSome: (parent) => traceIdOf(parent.traceId),
        }),
        get sessionId() {
          return sessionId
        },
        bindSession: (id) =>
          Effect.sync(() => {
            sessionId = id
          }),
        get endpoint() {
          return endpoint
        },
        bindEndpoint: (route) =>
          Effect.sync(() => {
            endpoint = route
          }),
      })
      if (warned) return provided
      const peer = normalizeIp(Option.getOrUndefined(request.remoteAddress ?? Option.none()))
      if (
        peer === undefined ||
        trusted(peer) ||
        !onThisNetwork(peer) ||
        request.headers['x-forwarded-for'] === undefined
      ) {
        return provided
      }
      warned = true
      return Effect.andThen(
        Effect.logWarning(
          `a proxy at ${peer} is forwarding requests, and QUALY_TRUSTED_PROXIES does not name it: every client is recorded as ${peer} and shares its sign-in limits until it does`,
        ),
        provided,
      )
    })
}

/**
 * Whether a peer is on this machine or its private network, where the proxy
 * of a misconfigured deployment stands.
 *
 * The case the warning above is for: a forwarded header from a public peer is
 * a client writing its own, which is ignored as it should be; one from a
 * private or loopback peer is almost always the deployment's own proxy - the
 * compose network's gateway, a sidecar - that nobody declared. Nothing says
 * so otherwise: the process works, and every visitor has the proxy's address.
 */
const localNetworks = new BlockList()
localNetworks.addSubnet('127.0.0.0', 8, 'ipv4')
localNetworks.addSubnet('10.0.0.0', 8, 'ipv4')
localNetworks.addSubnet('172.16.0.0', 12, 'ipv4')
localNetworks.addSubnet('192.168.0.0', 16, 'ipv4')
localNetworks.addSubnet('169.254.0.0', 16, 'ipv4')
localNetworks.addAddress('::1', 'ipv6')
localNetworks.addSubnet('fc00::', 7, 'ipv6')
localNetworks.addSubnet('fe80::', 10, 'ipv6')

const onThisNetwork = (ip: string): boolean =>
  localNetworks.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6')
