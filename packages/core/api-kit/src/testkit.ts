import { Effect, Layer } from 'effect'
import type { Addressed, Addresses } from './address.ts'
import { RequestContext, type RequestContextShape } from './request.ts'

// Requests, for a suite that has none of its own.
//
// Whoever is anonymous is at the institution whose address they came to, and
// nowhere outside a request: there is no institution to fall back on. So a
// suite says which one it is at, in one of two ways.

/** a server of a suite's own, reached by this machine's IP address, at one institution */
export const servedAt = (slug: string): Addresses => ({
  base: new URL('http://localhost'),
  atIp: slug,
})

/** what a service finds out about a request nobody sent */
export const requestAt = (
  at: string | Addressed,
  said: Partial<Omit<RequestContextShape, 'addressed'>> = {},
): RequestContextShape => ({
  requestId: '00000000-0000-4000-8000-000000000000',
  clientIp: undefined,
  userAgent: undefined,
  traceId: undefined,
  sessionId: undefined,
  bindSession: () => Effect.void,
  publicHost: undefined,
  publicOrigin: undefined,
  endpoint: undefined,
  bindEndpoint: () => Effect.void,
  ...said,
  addressed: typeof at === 'string' ? { kind: 'institution', slug: at } : at,
})

/** everything run over this layer is asked by somebody at that institution */
export const askedAt = (...asked: Parameters<typeof requestAt>): Layer.Layer<RequestContext> =>
  Layer.succeed(RequestContext, requestAt(...asked))
