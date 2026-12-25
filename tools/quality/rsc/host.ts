import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { NodeHttpServer } from '@effect/platform-node'
import { Effect, Layer } from 'effect'
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'
import {
  composeShellPolicy,
  CSP_HEADER,
} from '../../../packages/plugins/infra/web/src/server/shell-policy.ts'
import { apiPort, dist, hostPort, site } from './run.ts'

// The host: the built handler in an Effect http server, with the faults a check
// may ask of it by cookie.

/** every render the host started, and whether its request's signal ended */
export const renders: { readonly path: string; aborted: boolean; streamed: boolean }[] = []

// Captured from authenticated real API reads; used only by the fast SSR probe.
export const overviewFixtures = new Map<string, string>()
export const overviewFixtureHits = new Map<string, number>()
export const overviewFixtureKey = (url: URL) => {
  const search = new URLSearchParams(url.search)
  search.sort()
  return `${url.pathname}?${search.toString()}`
}
export let slowActivityReads = 0
/** how many times a roster was answered with nobody scored yet */
let unscoredReads = 0
let activityGate: Promise<void> = Promise.resolve()
export const holdActivity = () => {
  let release!: () => void
  activityGate = new Promise<void>((resolve) => {
    release = resolve
  })
  return release
}

/**
 * The api's live channels, passed through to the backend as they are: the
 * upgrade, then the socket both ways. Effect's server answers every other
 * upgrade, as it registers to.
 */
const withLiveChannels = (server: ReturnType<typeof createServer>) => {
  const register = server.on.bind(server)
  const relay = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const upstream = connect(apiPort, '127.0.0.1', () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`]
      for (let at = 0; at < request.rawHeaders.length; at += 2) {
        lines.push(`${request.rawHeaders[at]}: ${request.rawHeaders[at + 1]}`)
      }
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`)
      upstream.write(head)
      socket.pipe(upstream).pipe(socket)
    })
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  }
  server.on = ((event: string, listener: (...args: any[]) => void) =>
    event === 'upgrade'
      ? register('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) =>
          request.url?.startsWith('/api')
            ? relay(request, socket, head)
            : listener(request, socket, head),
        )
      : register(event, listener)) as typeof server.on
  return server
}

export const mountHandler = async () => {
  // read by the handler as its module loads: where the api answers, and
  // which react it runs - a production host's, as run.ts sets it; under any
  // other the server writes development rows a production page cannot read
  // the render reads through this host, as the browser does, so a fault the
  // host injects is met by both
  process.env['QUALY_RENDER_API_ORIGIN'] = site
  process.env['NODE_ENV'] = 'production'
  const { default: handler } = (await import(path.join(dist, 'rsc/index.js'))) as {
    default: (
      request: Request,
      context: { nonce?: string; dispatchApi?: (request: Request) => Promise<Response> },
    ) => Promise<Response>
  }
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.json': 'application/json',
  }
  const client = path.join(dist, 'client')
  const app = HttpRouter.add(
    '*',
    '/*',
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      const url = new URL(request.url, site)
      // two cookies and a second line for one of them: what the host hands on
      if (url.pathname === '/__acceptance/cookies') {
        return HttpServerResponse.fromWeb(
          new Response('ok', {
            headers: [
              ['set-cookie', 'probe_a=1; Path=/'],
              ['set-cookie', 'probe_b=2; Path=/; HttpOnly'],
              ['set-cookie', 'probe_a=3; Path=/elsewhere'],
            ],
          }),
        )
      }
      const file = path.join(client, path.normalize(url.pathname))
      if (
        url.pathname !== '/' &&
        file.startsWith(client) &&
        fs.existsSync(file) &&
        fs.statSync(file).isFile()
      ) {
        return HttpServerResponse.uint8Array(fs.readFileSync(file), {
          contentType: types[path.extname(file)] ?? 'application/octet-stream',
        })
      }
      // A session that goes after the document started: the reader's desk
      // answered as a lapsed session, for whoever carries the fault's cookie
      if (
        url.pathname.endsWith('/me/overview') &&
        /(?:^|;\s*)acceptance_fault=session(?:;|$)/.test(String(request.headers['cookie'] ?? ''))
      ) {
        return HttpServerResponse.text(JSON.stringify({ _tag: 'SESSION_EXPIRED' }), {
          status: 401,
          contentType: 'application/json',
        })
      }
      // A server that cannot say which ways in this workspace has: the list
      // answered with a status the contract does not name
      if (
        url.pathname.endsWith('/auth/login-methods') &&
        /(?:^|;\s*)acceptance_fault=login-methods(?:;|$)/.test(
          String(request.headers['cookie'] ?? ''),
        )
      ) {
        return HttpServerResponse.text('unavailable', { status: 503 })
      }
      if (url.pathname.startsWith('/api') || url.pathname.startsWith('/health')) {
        if (
          (/\/roster(?:\/people)?$/.test(url.pathname) &&
            /(?:^|;\s*)acceptance_fault=roster-slow(?:;|$)/.test(
              String(request.headers['cookie'] ?? ''),
            )) ||
          (url.pathname.endsWith('/me/activity') &&
            /(?:^|;\s*)acceptance_fault=activity-slow(?:;|$)/.test(
              String(request.headers['cookie'] ?? ''),
            ))
        ) {
          if (url.pathname.endsWith('/me/activity')) {
            slowActivityReads++
            yield* Effect.promise(() => activityGate)
          } else {
            yield* Effect.sleep(900)
          }
        }
        const web = yield* HttpServerRequest.toWeb(request)
        const upstream = yield* Effect.promise((signal) =>
          fetch(`http://127.0.0.1:${apiPort}${url.pathname}${url.search}`, {
            method: web.method,
            headers: web.headers,
            body: web.body,
            duplex: 'half',
            signal,
            redirect: 'manual',
          }),
        )
        // A round somebody files in whose people are not scored yet on the first
        // read of them: what a large one answers while it works the points out.
        if (
          web.method === 'GET' &&
          upstream.ok &&
          /\/roster(?:\/people)?$/.test(url.pathname) &&
          /(?:^|;\s*)acceptance_fault=points-slow(?:;|$)/.test(web.headers.get('cookie') ?? '')
        ) {
          const data = (yield* Effect.promise(() => upstream.json())) as Record<string, unknown>
          const said = url.pathname.endsWith('/roster')
            ? { ...data, begun: true }
            : unscoredReads++ > 0
              ? data
              : {
                  ...data,
                  items: (data['items'] as readonly object[]).map((one) => ({
                    ...one,
                    total: null,
                    points: null,
                  })),
                  scoredAt: null,
                  scoring: true,
                }
          return HttpServerResponse.text(JSON.stringify(said), { contentType: 'application/json' })
        }
        // Non-zero notices for the first-paint probe, after normal access checks.
        if (
          web.method === 'GET' &&
          upstream.ok &&
          /(?:^|;\s*)acceptance_notices=on(?:;|$)/.test(web.headers.get('cookie') ?? '') &&
          /\/batches\/[^/]+\/(?:review-alerts|participant-placements|access\/sync)$/.test(
            url.pathname,
          )
        ) {
          const data = (yield* Effect.promise(() => upstream.json())) as Record<string, unknown>
          const counts = url.pathname.endsWith('/review-alerts')
            ? {
                groups: [],
                blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
                unreachable: { routes: [], cannotSubmit: 2, cannotAppeal: 1 },
              }
            : url.pathname.endsWith('/participant-placements')
              ? { changedTotal: 2 }
              : { pendingTotal: 2 }
          return HttpServerResponse.text(JSON.stringify({ ...data, ...counts }), {
            contentType: 'application/json',
          })
        }
        const copy = new Response(upstream.body, upstream)
        copy.headers.delete('content-length')
        copy.headers.delete('content-encoding')
        return HttpServerResponse.fromWeb(copy)
      }
      // a nonce for this response alone, named by the policy it goes out under
      const nonce = randomBytes(16).toString('base64')
      const controller = new AbortController()
      const seen = { path: url.pathname + url.search, aborted: false, streamed: false }
      renders.push(seen)
      controller.signal.addEventListener('abort', () => (seen.aborted = true))
      const response = yield* Effect.promise(() =>
        handler(
          new Request(new URL(url.pathname + url.search, site), {
            method: request.method,
            headers: request.headers as Record<string, string>,
            signal: controller.signal,
          }),
          {
            nonce,
            dispatchApi: (incoming) => {
              const url = new URL(incoming.url)
              const cookie = incoming.headers.get('cookie') ?? ''
              const fast = /(?:^|;\s*)acceptance_fixture=overview-fast(?:;|$)/.test(cookie)
              const slow = /(?:^|;\s*)acceptance_fixture=overview-slow(?:;|$)/.test(cookie)
              if (
                (fast || (slow && url.pathname.endsWith('/me/overview'))) &&
                overviewFixtures.has(overviewFixtureKey(url))
              ) {
                const key = overviewFixtureKey(url)
                overviewFixtureHits.set(key, (overviewFixtureHits.get(key) ?? 0) + 1)
                return Promise.resolve(
                  new Response(overviewFixtures.get(key), {
                    headers: { 'content-type': 'application/json' },
                  }),
                )
              }
              return fetch(incoming)
            },
          },
        ),
      ).pipe(Effect.onInterrupt(() => Effect.sync(() => controller.abort())))
      const body = response.body
      // the render goes on as long as its body is read; a reader who goes
      // away lets the body go, and the render's signal ends with it
      const relayed =
        body === null
          ? null
          : new ReadableStream<Uint8Array>({
              async start(sink) {
                const reader = body.getReader()
                try {
                  for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    sink.enqueue(value)
                  }
                  seen.streamed = true
                  sink.close()
                } catch (error) {
                  sink.error(error)
                }
              },
              cancel(reason) {
                controller.abort(reason)
                return body.cancel(reason)
              },
            })
      const headers = new Headers(response.headers)
      headers.set(CSP_HEADER.enforce, composeShellPolicy([], { scriptNonce: nonce }))
      return HttpServerResponse.fromWeb(new Response(relayed, { status: response.status, headers }))
    }),
  )
  const launched = Effect.runFork(
    Layer.launch(
      HttpRouter.serve(app, { disableLogger: true }).pipe(
        Layer.provide(
          NodeHttpServer.layer(() => withLiveChannels(createServer()), { port: hostPort }),
        ),
      ),
    ),
  )
  for (let tries = 0; tries < 100; tries += 1) {
    const up = await fetch(`${site}/__acceptance/cookies`).then(
      () => true,
      () => false,
    )
    if (up) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return launched
}
