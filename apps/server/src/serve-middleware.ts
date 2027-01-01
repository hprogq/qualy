import { ByteSize, Effect as Eff } from 'effect'
import type { Effect } from 'effect'
import { HttpServerRequest as Incoming } from 'effect/http'
import type { HttpServerRequest, HttpServerResponse } from 'effect/http'
import type { Addresses } from '@qualy/api-kit/address'
import { askingOnce } from '@qualy/api-kit/asked-once'
import { requestOriginGuard } from '@qualy/api-kit/origin'
import { storableTextGuard } from '@qualy/api-kit/storable-text'
import {
  httpMetrics,
  requestContext,
  routeSpanNames,
  serverSpans,
  type RequestContext,
} from '@qualy/api-kit/request'
import { accessLog } from './access-log.ts'
import { knownAddress } from './known-address.ts'
import { clientCompatibility, type ProtocolWindow } from './client-compatibility.ts'
import type { LoggingSettings } from './logging.ts'
import { responseHeaders } from './response-headers.ts'

// The chain every request passes through before the router, in one place
// so a test can serve a router of its own behind exactly what production
// serves behind.
//
// Outermost is the server span. It is ours rather than the platform's -
// whose tracer writes the query onto the span, and a query can be a
// credential - so the platform's is switched off where the server is built
// (`platformTracerOff`) and this one opens the span every later link runs
// under. Then the request context, outside whatever reads it. Then
// the access log, so it can name the request id, and the RED histogram,
// both of which read the route template that routeSpanNames writes onto
// the span from innermost - which is why that one sits last but one. The
// response headers sit just outside the origin guard, so a refusal carries
// them like any other api answer. Within them an address that is none of
// this deployment's is answered, before anything is asked about the request.
// The origin guard sits inside them: a
// refusal is still a request line in the log and a 403 in the histogram,
// and it needs no route to decide. Innermost of all is the web client's
// protocol check, inside the origin guard so that a request from elsewhere
// learns nothing about the window before it is refused, and outside the
// router so that a page this api no longer speaks to never reaches a
// handler. Inside that, the check that an address carries no text
// PostgreSQL could not store and that a body names its type. A JSON body is
// checked past the router instead, on the api's own routes (api-kit's
// `storableBodies`), because only there is it known whether the endpoint
// decodes the body or streams it; the body ceiling is provided around the
// router for that read as much as for the endpoint's. The api's own
// not-found is not here: the platform writes the router's empty 404 before
// any serve middleware runs, so that answer is a catch-all route of the
// mount instead (api-kit's route fallback). Closest to the router, a request
// that only reads is given somewhere to keep what it has asked the database
// (api-kit's `askingOnce`), so its parts do not each ask it again.

/**
 * What one request body may weigh.
 *
 * `MaxBodySize` defaults to undefined, which reads as no ceiling at all, so
 * without this every json endpoint buffered whatever was sent before any
 * schema looked at it. The number is the largest body the product can
 * legitimately produce with room to spare: an administrative act names at
 * most 5000 participants and may exclude 5000 more, which is around 380 KB
 * of identifiers. Uploads do not pass through here - a file arrives on its
 * own raw route and is read as a stream - and a route needing a different
 * ceiling provides its own the way the csp report route already does.
 */
const MAX_BODY = ByteSize.mebibytes(2)

export const serveMiddleware = (options: {
  readonly trustedProxies: readonly string[]
  /** how the deployment is reached; an address that is none of it is not found */
  readonly addresses: Addresses
  readonly access: LoggingSettings['access']
  /** the generations of web client this api speaks; the contract's unless a test says otherwise */
  readonly clientProtocol?: ProtocolWindow
  /** say once when an undeclared proxy on this network forwards requests; production does */
  readonly warnUntrustedProxy?: boolean
}) => {
  const withServerSpan = serverSpans({ trustedProxies: options.trustedProxies })
  const withRequestContext = requestContext({
    trustedProxies: options.trustedProxies,
    addresses: options.addresses,
    warnUntrustedProxy: options.warnUntrustedProxy,
  })
  const withMetrics = httpMetrics({ trustedProxies: options.trustedProxies })
  const withAccessLog = accessLog(options.access)
  const guard = requestOriginGuard({ trustedProxies: options.trustedProxies })
  const compatible = clientCompatibility(options.clientProtocol)
  const known = knownAddress()
  return <E, R>(
    httpApp: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  ): Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    E,
    Exclude<R, RequestContext> | HttpServerRequest.HttpServerRequest
  > =>
    withServerSpan(
      withRequestContext(
        withAccessLog(
          withMetrics(
            routeSpanNames(
              responseHeaders(
                known(
                  guard(
                    compatible(
                      Eff.provideService(
                        storableTextGuard(askingOnce(httpApp)),
                        Incoming.MaxBodySize,
                        MAX_BODY,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    )
}
