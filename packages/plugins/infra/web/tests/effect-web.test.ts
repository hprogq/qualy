import { NodeHttpServer } from '@effect/platform-node'
import {
  ClientAssembly,
  clientAssemblyLayer,
  type ReleaseStanding,
} from '@qualy/api-kit/client-assembly'
import {
  Cause,
  Context,
  Effect,
  Exit,
  Layer,
  Logger,
  Metric,
  References,
  Schema,
  Scope,
} from 'effect'
import { FetchHttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { OtlpSerialization, OtlpTracer } from 'effect/observability'
import fs from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { QUALY_RELEASE_ENDPOINT, ReleaseProbeSchema } from '@qualy/release-contract'
import { AssemblyInfo } from '@qualy/api-kit/assembled'
import { NodeServer } from '@qualy/api-kit/node'
import { httpMetrics, platformTracerOff, routeSpanNames, serverSpans } from '@qualy/api-kit/request'
import { WebConfig, namesHiddenPath, routes } from '../src/server/index.ts'
import { composeShellPolicy, ShellPolicyHeader } from '../src/server/shell-policy.ts'
import { viteLogger } from '../src/dev/index.ts'
import { TEST_CONTRACT, TEST_HASH, installTestRelease, placeTestServer } from './support/store.ts'

// The boundary between the api and the browser shell.
//
// A spa fallback answers html for anything it does not recognise, which is
// what makes deep links work and what makes a mistyped endpoint look like a
// success. The api owns everything under its mount, matched or not: a request
// to /api/nope has to be a 404, not a page.
//
// This is not hypothetical. A client built with the mount as its base asked
// for /api/api/app/manifest, and the fallback answered 200 with the shell, so
// the browser failed on parsing html as json rather than on a 404 - four
// layers from the line that caused it.

// The serving half is a deployment's: a development backend leaves the
// browser to the dev service in front of it, so these cases say which they
// are testing rather than relying on whatever NODE_ENV the runner has.
process.env.NODE_ENV = 'production'

const port = 3191
const base = `http://127.0.0.1:${port}`

// A store of its own, not the staged build.
//
// Every property here is about which side of the api mount a path falls on
// and what each side is cached as, and none of them reads the bundle.
// Pointing at client-dist made the suite depend on `pnpm build` having run,
// which on CI it has not: the whole file died with WebUnservable, in a job
// where the build step comes after the tests. It also meant these assertions
// could only run after a full frontend build, for no gain.
const HASH = TEST_HASH
const installFixture = installTestRelease

const assetRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-assets-'))
// Two releases an open tab could still be running, beside the one this
// process pins: one from an earlier deployment of the SAME assembly, which
// is the tab this store exists to keep working, and one built from a
// different plugin selection. The default install goes last so the pointer
// names it again.
installFixture(assetRoot, { releaseId: 'kept-release' })
installFixture(assetRoot, { releaseId: 'foreign-release', hash: 'sha256:another-assembly' })
// the same plugins, and a browser half that offers different surfaces: a
// page added, renamed or removed in ordinary code, which the assembly hash
// cannot see because page ids are not part of what a lock records
installFixture(assetRoot, {
  releaseId: 'other-surfaces-release',
  browserContract: 'sha256:other-surfaces',
})
installFixture(assetRoot)
// the server's half of the same build, placed beside it as staging does
const serverRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-server-'))
placeTestServer(serverRoot)
const assemblyInfo = Layer.succeed(
  AssemblyInfo,
  AssemblyInfo.of({ resolutionHash: HASH, browserContractHash: TEST_CONTRACT }),
)
// a policy already frozen: which header the shell sends is another suite's question
const policy = Layer.succeed(
  ShellPolicyHeader,
  ShellPolicyHeader.of({
    value: () => "default-src 'self'",
    forDocument: (nonce) => composeShellPolicy([], { scriptNonce: nonce }),
  }),
)

let scope: Scope.Closeable
let receiver: Server
const exported: {
  name: string
  traceId: string
  spanId: string
  parentSpanId?: string
  attributes: { key: string; value: { stringValue?: string } }[]
}[] = []
/** what this process says about a release a page claims to be running */
let standingOf: (releaseId: string) => ReleaseStanding

beforeAll(async () => {
  receiver = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        resourceSpans?: { scopeSpans: { spans: typeof exported }[] }[]
      }
      for (const resource of body.resourceSpans ?? [])
        for (const group of resource.scopeSpans) exported.push(...group.spans)
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{}')
    })
  })
  // the system picks the port: a fixed one collided with another test file's
  // listener whenever the two files happened to run side by side
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve))
  const { port: receiverPort } = receiver.address() as AddressInfo
  scope = await Effect.runPromise(Scope.make())
  // built first and handed in, so the test can ask the registry the same
  // question the serve chain asks it per request. The judgement itself is
  // registered by the plugin while its own layer builds; nothing here
  // reaches into the plugin to get it.
  const registry = await Effect.runPromise(Layer.buildWithScope(clientAssemblyLayer, scope))
  const assembly = Context.getUnsafe(registry, ClientAssembly)
  standingOf = assembly.standingOf
  const application = HttpRouter.serve(
    Layer.mergeAll(
      // one declared api route, so "unmatched inside the prefix" is a real
      // case rather than the only case
      HttpRouter.add('GET', `${QUALY_API_PREFIX}/probe`, HttpServerResponse.text('probe')),
      routes,
    ),
    {
      middleware: (app) =>
        Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
          const instrumented = serverSpans()(httpMetrics()(routeSpanNames(app)))
          return request.headers['x-test-tracing'] === 'off'
            ? Effect.withTracerEnabled(instrumented, false)
            : instrumented
        }),
    },
  ).pipe(
    Layer.provide(platformTracerOff),
    Layer.provide(
      OtlpTracer.layer({
        url: `http://127.0.0.1:${receiverPort}/v1/traces`,
        resource: { serviceName: 'web-test' },
        exportInterval: 50,
      }).pipe(Layer.provide(OtlpSerialization.layerJson), Layer.provide(FetchHttpClient.layer)),
    ),
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(
          WebConfig,
          WebConfig.of({ assetRoot, sourceRoot: assetRoot, serverRoot, cspMode: 'report' }),
        ),
        Layer.sync(NodeServer, () => createServer()),
        assemblyInfo,
        policy,
        Layer.succeed(ClientAssembly, assembly),
      ),
    ),
    Layer.provide(NodeHttpServer.layer(createServer, { port })),
  )
  await Effect.runPromise(Layer.buildWithScope(application, scope))
}, 30_000)

afterAll(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  receiver.closeAllConnections()
  await new Promise<void>((resolve, reject) =>
    receiver.close((error) => (error ? reject(error) : resolve())),
  )
  fs.rmSync(assetRoot, { recursive: true, force: true })
  fs.rmSync(serverRoot, { recursive: true, force: true })
})

describe('what the shell refuses to serve', () => {
  it('reads a hidden name through its escapes', () => {
    // The guard used to test the raw url, while the file lookup works from
    // the decoded one: `%2E` is a dot and `%2F` is a separator, so the raw
    // text named the release's own metadata while carrying neither.
    for (const hidden of [
      '/.qualy-release.json',
      '/%2Equaly-release.json',
      '/assets%2F.hidden',
      '/a/.git/config',
      // an escape that does not decode cannot name a servable file either
      '/%ZZ',
    ]) {
      expect(namesHiddenPath(hidden), hidden).toBe(true)
    }
    for (const served of ['/', '/index.html', '/assets/index-abc.js', '/ping', '/batches?x=1']) {
      expect(namesHiddenPath(served), served).toBe(false)
    }
  })
})

describe('documents against the api mount', () => {
  it('keeps the rendered route metric when the incoming trace is unsampled', async () => {
    await (
      await fetch(`${base}/telemetry-unsampled/private-id.rsc`, {
        headers: { traceparent: '00-0123456789abcdef0123456789abcdef-00f067aa0ba902b7-00' },
      })
    ).text()
    const snapshot = await Effect.runPromise(Metric.snapshot)
    expect(
      snapshot.some(
        (state) =>
          state.id === 'http.server.request.duration' &&
          state.attributes?.['http.route'] === '/telemetry-unsampled/:id' &&
          state.attributes?.['qualy.web.request_kind'] === 'rsc',
      ),
    ).toBe(true)
  })
  it('keeps the rendered route metric when tracing is disabled', async () => {
    await (
      await fetch(`${base}/telemetry-noop/private-id?token=secret`, {
        headers: { 'x-test-tracing': 'off' },
      })
    ).text()
    const snapshot = await Effect.runPromise(Metric.snapshot)
    expect(
      snapshot.some(
        (state) =>
          state.id === 'http.server.request.duration' &&
          state.attributes?.['http.route'] === '/telemetry-noop/:id' &&
          state.attributes?.['qualy.web.request_kind'] === 'document',
      ),
    ).toBe(true)
  })
  it('labels rendered page metrics with the template without labeling asset paths', async () => {
    const traceId = 'aaaabbbbccccddddeeeeffff00001234'
    await (
      await fetch(`${base}/telemetry/private-id?token=secret`, {
        headers: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` },
      })
    ).text()
    await (await fetch(`${base}/telemetry/private-id.rsc?token=secret`)).text()
    await (await fetch(`${base}/assets/index-current.js`)).text()
    const snapshot = await Effect.runPromise(Metric.snapshot)
    const labels = snapshot
      .filter((state) => state.id === 'http.server.request.duration')
      .map((state) => state.attributes?.['http.route'])
    expect(labels).toContain('/telemetry/:id')
    expect(labels).not.toContain('/assets/index-current.js')
    const kinds = snapshot
      .filter(
        (state) =>
          state.id === 'http.server.request.duration' &&
          state.attributes?.['http.route'] === '/telemetry/:id',
      )
      .map((state) => state.attributes?.['qualy.web.request_kind'])
    expect(kinds).toContain('document')
    expect(kinds).toContain('rsc')
    expect(JSON.stringify(labels)).not.toContain('private-id')
    expect(JSON.stringify(labels)).not.toContain('secret')
    const own = () =>
      exported.find(({ traceId: of, name }) => of === traceId && name.startsWith('GET '))
    await vi.waitFor(() => expect(own()).toBeDefined(), { timeout: 3000 })
    const span = own()
    expect(span?.name).toBe('GET /telemetry/:id')
    expect(
      span?.attributes.find((attribute) => attribute.key === 'url.path')?.value.stringValue,
    ).toBe('/telemetry/:id')
    expect(JSON.stringify(span)).not.toContain('private-id')
    expect(JSON.stringify(span)).not.toContain('secret')
  })

  it('has what a document waits for under it, and tells its reads so', async () => {
    const traceId = 'aaaabbbbccccddddeeeeffff00005678'
    const answer = await fetch(`${base}/traced`, {
      headers: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` },
    })
    const told = answer.headers.get('x-test-traceparent')
    await answer.text()
    const of = (name: string) =>
      exported.find((one) => one.traceId === traceId && one.name.startsWith(name))
    await vi.waitFor(() => expect(of('GET ') && of('web.render')).toBeDefined(), { timeout: 3000 })
    expect(of('web.render')!.parentSpanId).toBe(of('GET ')!.spanId)
    expect(told).toBe(`00-${traceId}-${of('web.render')!.spanId}-01`)
  })

  it('records the route after a streamed document finishes', async () => {
    const response = await fetch(`${base}/telemetry-slow/private-id`)
    const reader = response.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('first')
    const snapshot = await Effect.runPromise(Metric.snapshot)
    expect(
      snapshot.some(
        (state) =>
          state.id === 'http.server.request.duration' &&
          state.attributes?.['http.route'] === '/telemetry-slow/:id',
      ),
    ).toBe(false)
    while (!(await reader.read()).done) {
      /* drain the stream */
    }
    let recorded = false
    for (let i = 0; i < 40 && !recorded; i++) {
      recorded = (await Effect.runPromise(Metric.snapshot)).some(
        (state) =>
          state.id === 'http.server.request.duration' &&
          state.attributes?.['http.route'] === '/telemetry-slow/:id',
      )
      if (!recorded) await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(recorded).toBe(true)
  })
  it("draws a document for a route the browser owns, through this process's own api", async () => {
    const response = await fetch(`${base}/ping`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    const body = await response.text()
    expect(body).toContain('data-path="/ping"')
    // the render reads through this process, over loopback, on its own port
    expect(body).toMatch(/data-api="http:\/\/127\.0\.0\.1:\d+"/)
  })

  it('leaves a declared api route alone', async () => {
    const response = await fetch(`${base}${QUALY_API_PREFIX}/probe`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('probe')
  })

  it('refuses to build at all when the assets it would serve are absent', async () => {
    // Enabling this plugin is a claim that the shell can be served, so a
    // missing build is a startup failure rather than a silent downgrade to a
    // headless deployment. Asserted here because the suite used to depend on
    // the staged build existing, which both hid this property and made the
    // file die outright on CI, where the tests run before the build.
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-empty-'))
    try {
      const exit = await Effect.runPromiseExit(
        Effect.scoped(
          Layer.build(
            routes.pipe(
              Layer.provide(
                Layer.mergeAll(
                  Layer.succeed(
                    WebConfig,
                    WebConfig.of({
                      assetRoot: empty,
                      sourceRoot: empty,
                      serverRoot,
                      cspMode: 'report',
                    }),
                  ),
                  Layer.sync(NodeServer, () => createServer()),
                  assemblyInfo,
                  policy,
                  clientAssemblyLayer,
                  HttpRouter.layer,
                ),
              ),
            ),
          ),
        ),
      )
      expect(Exit.isFailure(exit)).toBe(true)
    } finally {
      fs.rmSync(empty, { recursive: true, force: true })
    }
  })

  it("refuses to start without the server that draws its release, or with another release's", async () => {
    const buildWith = (root: string) =>
      Effect.runPromiseExit(
        Effect.scoped(
          Layer.build(
            routes.pipe(
              Layer.provide(
                Layer.mergeAll(
                  Layer.succeed(
                    WebConfig,
                    WebConfig.of({
                      assetRoot,
                      sourceRoot: assetRoot,
                      serverRoot: root,
                      cspMode: 'report',
                    }),
                  ),
                  Layer.sync(NodeServer, () => createServer()),
                  assemblyInfo,
                  policy,
                  clientAssemblyLayer,
                  HttpRouter.layer,
                ),
              ),
            ),
          ),
        ),
      )
    const none = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-no-server-'))
    const another = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-other-server-'))
    try {
      expect(Exit.isFailure(await buildWith(none))).toBe(true)
      // a server built with another release: its documents link assets that
      // are not this release's
      placeTestServer(another, 'another-release')
      expect(Exit.isFailure(await buildWith(another))).toBe(true)
    } finally {
      fs.rmSync(none, { recursive: true, force: true })
      fs.rmSync(another, { recursive: true, force: true })
    }
  })

  it('refuses a release built from a different assembly, and one without metadata', async () => {
    // the release and the process each name their assembly; a mismatch means
    // the browser registry and the served api are different selections
    const buildAt = (root: string, info: Layer.Layer<AssemblyInfo>) =>
      Effect.runPromiseExit(
        Effect.scoped(
          Layer.build(
            routes.pipe(
              Layer.provide(
                Layer.mergeAll(
                  Layer.succeed(
                    WebConfig,
                    WebConfig.of({
                      assetRoot: root,
                      sourceRoot: root,
                      serverRoot,
                      cspMode: 'report',
                    }),
                  ),
                  Layer.sync(NodeServer, () => createServer()),
                  clientAssemblyLayer,
                  info,
                  policy,
                  HttpRouter.layer,
                ),
              ),
            ),
          ),
        ),
      )
    const other = Layer.succeed(
      AssemblyInfo,
      AssemblyInfo.of({ resolutionHash: 'sha256:other', browserContractHash: TEST_CONTRACT }),
    )
    expect(Exit.isFailure(await buildAt(assetRoot, other))).toBe(true)

    // The same refusal for the half the assembly hash cannot see. Adding,
    // renaming or removing a page or a slot moves no lock and bumps no
    // version, so a server updated over a reused store would answer a
    // manifest naming surfaces its own bundle cannot render.
    const movedSurfaces = Layer.succeed(
      AssemblyInfo,
      AssemblyInfo.of({ resolutionHash: HASH, browserContractHash: 'sha256:one-more-page' }),
    )
    expect(Exit.isFailure(await buildAt(assetRoot, movedSurfaces))).toBe(true)

    const unstamped = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-unstamped-'))
    try {
      installFixture(unstamped, { metadata: false })
      expect(Exit.isFailure(await buildAt(unstamped, assemblyInfo))).toBe(true)
    } finally {
      fs.rmSync(unstamped, { recursive: true, force: true })
    }
  })

  it('sends a document under its own policy and privately, its public files uncached, and the hashed assets immutable', async () => {
    // a document is somebody's, drawn for them: never cached, and its inline
    // scripts run by a nonce made for this response alone
    const page = await fetch(`${base}/`)
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('private, no-store')
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(page.headers.get('cross-origin-opener-policy')).toBe('same-origin')
    const policyOf = (response: Response) =>
      response.headers.get('content-security-policy-report-only') ?? ''
    const nonceOf = (body: string) => /data-nonce="([^"]+)"/.exec(body)?.[1]
    const first = nonceOf(await page.text())
    expect(first).toBeDefined()
    expect(policyOf(page)).toContain(`'nonce-${first!}'`)
    const again = await fetch(`${base}/`)
    const second = nonceOf(await again.text())
    expect(second).not.toBe(first)
    expect(policyOf(again)).toContain(`'nonce-${second!}'`)
    // an icon is a public file of the release, not a hashed asset
    const icon = await fetch(`${base}/favicon.svg`)
    expect(icon.status).toBe(200)
    expect(icon.headers.get('cache-control')).toBe('no-cache')
    expect(icon.headers.get('x-content-type-options')).toBe('nosniff')
    // a hashed asset's name promises its bytes
    const asset = await fetch(`${base}/assets/index-current.js`)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('cache-control')).toBe('public,max-age=31536000,immutable')
    expect(asset.headers.get('x-frame-options')).toBeNull()
  })

  it('draws a revalidated document whole with its headers, never a bare 304', async () => {
    // A 304 carries none of the headers it revalidates, and a browser keeps
    // the ones it cached with the 200: a policy changed by the environment
    // alone never reached a visitor coming back.
    const first = await fetch(`${base}/`, { headers: { 'accept-encoding': 'identity' } })
    expect(first.headers.get('etag')).toBeNull()
    const again = await fetch(`${base}/`, {
      headers: {
        'accept-encoding': 'identity',
        'if-none-match': 'W/"35-1700000000000"',
        'if-modified-since': new Date().toUTCString(),
      },
    })
    expect(again.status).toBe(200)
    expect(again.headers.get('content-security-policy-report-only')).toContain("'nonce-")
    expect(again.headers.get('x-frame-options')).toBe('DENY')
  })

  it('never sends a document without its document headers, whatever the path looks like', async () => {
    // A path that names no file is a document, and it carries the document's
    // headers whatever it looks like: a path with an extension once came
    // back as the page itself with no policy and no frame refusal - a link
    // anybody can send.
    let served = 0
    for (const address of ['/portal.', '/x.', '/foo.bar/', '/a.b%20c', '/index.html.br']) {
      const response = await fetch(`${base}${address}`, {
        headers: { 'accept-encoding': 'br, gzip' },
      })
      // refusing the address outright would be as good an answer
      if (response.status === 404) continue
      served += 1
      expect(response.status, address).toBe(200)
      expect(response.headers.get('x-frame-options'), address).toBe('DENY')
      expect(response.headers.get('cross-origin-opener-policy'), address).toBe('same-origin')
      expect(response.headers.get('content-security-policy-report-only'), address).toContain(
        "'nonce-",
      )
    }
    expect(served).toBeGreaterThan(0)
  })

  it('answers a range it cannot serve with the whole file, and finishes the answer', async () => {
    // A backwards range made the file server write a 206 head and then throw:
    // the response never finished and the client simply waited.
    for (const address of ['/', '/assets/index-current.js']) {
      for (const range of ['bytes=5-1', 'bytes=100-50', 'bytes=-5', 'bytes=0-1,4-5', 'lines=1-2']) {
        const response = await fetch(`${base}${address}`, {
          headers: { range },
          signal: AbortSignal.timeout(5_000),
        })
        expect(response.status, `${address} ${range}`).toBe(200)
        expect((await response.text()).length, `${address} ${range}`).toBeGreaterThan(5)
      }
    }
    // an ordinary range is still a range
    const partial = await fetch(`${base}/assets/index-current.js`, {
      headers: { range: 'bytes=0-5' },
      signal: AbortSignal.timeout(5_000),
    })
    expect(partial.status).toBe(206)
    expect(await partial.text()).toBe('export')
  })

  it('keeps serving an asset the current release does not name, for the tab that still needs it', async () => {
    const asset = await fetch(`${base}/assets/page-old.js`)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('cache-control')).toBe('public,max-age=31536000,immutable')
    expect(await asset.text()).toContain('old')
  })

  it('answers which release it serves, uncached, outside the api mount', async () => {
    const response = await fetch(`${base}${QUALY_RELEASE_ENDPOINT}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin')
    // the bytes as they go out: which release, and nothing about the host
    const body: unknown = await response.json()
    expect(body).toEqual({ schema: 2, releaseId: 'test-release' })
    expect(Schema.decodeUnknownSync(ReleaseProbeSchema)(body).releaseId).toBe('test-release')
  })

  it('tells the host which assembly each release a page might claim was built from', () => {
    // The judgement the serve chain asks for per request, answered by the
    // only thing that can: the store records, beside each installed
    // release's shell, the assembly it was built from.
    //
    // Same assembly is one answer for two cases on purpose - this process's
    // own release and an older one built the same way - because an older tab
    // going on working is what keeping releases around is FOR. A different
    // selection is not a code difference: that page has screens whose api
    // may not be here, and will ask a manifest for surfaces its own bundle
    // does not carry.
    expect(standingOf('test-release')).toBe('compatible')
    expect(standingOf('kept-release')).toBe('compatible')
    expect(standingOf('foreign-release')).toBe('other-assembly')
    // the assembly matches and the browser contract does not, which is the
    // case the assembly hash alone could not catch: same plugins, different
    // surfaces, and a manifest this page's own bundle cannot render
    expect(standingOf('other-surfaces-release')).toBe('other-assembly')
    // collected, or never here at all: nothing to compare, so nothing to allow
    expect(standingOf('r_collectedLongAgo')).toBe('unknown')
  })

  it('serves the release it pinned at boot, whatever the pointer says later', async () => {
    // an installer moves the pointer to a newer release while this process
    // runs: this process is one api assembly and one shell, until replaced
    installFixture(assetRoot, { releaseId: 'other-release' })
    expect(JSON.parse(fs.readFileSync(path.join(assetRoot, 'current.json'), 'utf8'))).toEqual({
      schema: 1,
      releaseId: 'other-release',
    })
    const page = await fetch(`${base}/`)
    expect(await page.text()).toContain('>test-release</p>')
    const probe = Schema.decodeUnknownSync(ReleaseProbeSchema)(
      await (await fetch(`${base}${QUALY_RELEASE_ENDPOINT}`)).json(),
    )
    expect(probe.releaseId).toBe('test-release')
  })

  it('answers 404 for an asset removed after boot, and stays up', async () => {
    // an installer's collection took the file away while this host ran; a
    // table of files taken at boot made the host open what was gone and
    // die of the stream's error
    const removed = path.join(assetRoot, 'assets', 'removed-after-boot.js')
    fs.writeFileSync(removed, 'export {}\n')
    const before = await fetch(`${base}/assets/removed-after-boot.js`)
    expect(before.status).toBe(200)
    fs.rmSync(removed)
    const after = await fetch(`${base}/assets/removed-after-boot.js`)
    expect(after.status).toBe(404)
    expect((await fetch(`${base}/`)).status).toBe(200)
  })

  it('answers a missing asset with a 404 and never with a document', async () => {
    for (const missing of ['/assets/nope.js', '/assets/', '/assets']) {
      const response = await fetch(`${base}${missing}`)
      expect(response.status, missing).toBe(404)
      expect(response.headers.get('content-type') ?? '').not.toContain('text/html')
    }
    // and nothing of the store's own is reachable: its own metadata is
    // hidden, and anything else is a path the renderer answers, never a file
    expect((await fetch(`${base}/.qualy-release.json`)).status).toBe(404)
    for (const internal of ['/current.json', '/releases/test-release/favicon.svg']) {
      const response = await fetch(`${base}${internal}`)
      expect(await response.text(), internal).toContain('<title>drawn</title>')
    }
  })

  it('refuses an unmatched path inside the api mount instead of serving html', async () => {
    for (const path of [
      `${QUALY_API_PREFIX}/nope`,
      // the doubled mount, which is what a client built with the prefix as its
      // base actually asks for
      `${QUALY_API_PREFIX}${QUALY_API_PREFIX}/app/manifest`,
      QUALY_API_PREFIX,
    ]) {
      const response = await fetch(`${base}${path}`)
      expect(response.status, `${path} should not be answered by the shell`).toBe(404)
      expect(response.headers.get('content-type') ?? '').not.toContain('text/html')
      // the api's own tagged 404, read by its tag like every other refusal
      expect(await response.json()).toEqual({
        _tag: 'API_ROUTE_NOT_FOUND',
        message: expect.any(String),
      })
    }
  })
})

// Vite calls its logger synchronously from its own work, so the adapter cannot
// yield*. What matters is that a line still arrives at the application's
// logger, with its level intact - otherwise the dev output is two formats
// again and nobody notices until they are reading it.
describe("vite's logger, adapted", () => {
  const captured = async (
    expected: number,
    use: (logger: Awaited<ReturnType<typeof build>>) => void,
  ) => {
    const lines: string[] = []
    await Effect.runPromise(
      Effect.gen(function* () {
        const logger = yield* viteLogger
        use(logger)
        // the forked drain runs on its own fiber; a fixed sleep raced the
        // scheduler under a loaded suite, so wait for the lines themselves,
        // then one settle tick so an unexpected extra line still shows up
        const deadline = Date.now() + 5_000
        while (lines.length < expected && Date.now() < deadline) {
          yield* Effect.sleep(5)
        }
        yield* Effect.sleep(20)
      }).pipe(
        Effect.scoped,
        Effect.provideService(References.MinimumLogLevel, 'Debug'),
        Effect.provide(
          Logger.layer([
            Logger.make(({ logLevel, message }) => lines.push(`${logLevel}:${String(message)}`)),
          ]),
        ),
      ),
    )
    return lines
  }
  const build = () => Effect.runPromise(Effect.scoped(viteLogger))

  it('carries each level through to the application logger', async () => {
    expect(
      await captured(3, (logger) => {
        logger.info('mounted')
        logger.warn('careful')
        logger.error('broken')
      }),
    ).toEqual(['Info:mounted', 'Warn:careful', 'Error:broken'])
  })

  it('hands over the words without the colours vite wrapped them in', async () => {
    // exactly what vite writes for a reload: the logger downstream lets no
    // control character through, so an escape left in arrives as `[32m` text
    const reload = '\u001b[32mpage reload \u001b[39m\u001b[2m/src/client/i18n.ts\u001b[22m'
    expect(await captured(1, (logger) => logger.info(reload))).toEqual([
      'Debug:page reload /src/client/i18n.ts',
    ])
  })

  it('says a repeated warning once, and remembers that it warned', async () => {
    let logger: Awaited<ReturnType<typeof build>>
    const lines = await captured(1, (made) => {
      logger = made
      expect(made.hasWarned).toBe(false)
      made.warnOnce('same')
      made.warnOnce('same')
    })
    expect(lines).toEqual(['Warn:same'])
    expect(logger!.hasWarned).toBe(true)
  })
})

// A deployment keeps its releases in a store that outlives images, and the
// deploy job installs each image's release there (src/assembly). The image
// still carries its own store: that is how a start knows which release it was
// built with, and so whether the deploy job ran for it.
describe('a deployment that keeps its releases apart from the image', () => {
  const imageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-image-'))
  installFixture(imageRoot)
  const stores: string[] = []
  const deploymentStore = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-web-deployment-'))
    stores.push(root)
    return root
  }
  afterAll(() => {
    for (const root of [imageRoot, ...stores]) fs.rmSync(root, { recursive: true, force: true })
  })

  /** a start against the deployment's store, and what it then says about a release a page claims */
  const start = async (releaseStore: string, claimed: readonly string[] = []) => {
    const scope = await Effect.runPromise(Scope.make())
    try {
      const registry = await Effect.runPromise(Layer.buildWithScope(clientAssemblyLayer, scope))
      const assembly = Context.getUnsafe(registry, ClientAssembly)
      const exit = await Effect.runPromiseExit(
        Layer.buildWithScope(
          routes.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(
                  WebConfig,
                  WebConfig.of({
                    assetRoot: imageRoot,
                    sourceRoot: imageRoot,
                    serverRoot,
                    releaseStore,
                    cspMode: 'report',
                  }),
                ),
                Layer.sync(NodeServer, () => createServer()),
                assemblyInfo,
                policy,
                Layer.succeed(ClientAssembly, assembly),
                HttpRouter.layer,
              ),
            ),
          ),
          scope,
        ),
      )
      return {
        refusal: Exit.isFailure(exit) ? Cause.pretty(exit.cause) : undefined,
        standings: claimed.map((releaseId) => assembly.standingOf(releaseId)),
      }
    } finally {
      await Effect.runPromise(Scope.close(scope, Exit.void))
    }
  }

  it("refuses to start until the deploy job has made this image's release the current one", async () => {
    const empty = await start(deploymentStore())
    expect(empty.refusal).toContain('deploy job')

    // the last deploy's release, still current: this image's was never installed
    const stale = deploymentStore()
    installFixture(stale, { releaseId: 'last-release' })
    const behind = await start(stale)
    expect(behind.refusal).toContain('last-release')
    expect(behind.refusal).toContain('test-release')
    expect(behind.refusal).toContain('deploy job')

    const relative = await start('web-releases')
    expect(relative.refusal).toContain('absolute')
  })

  it("serves from the deployment's store, which knows the releases before this one", async () => {
    const store = deploymentStore()
    installFixture(store, { releaseId: 'last-release' })
    installFixture(store)
    // the earlier release is in the deployment's store only, never in the image
    const started = await start(store, ['test-release', 'last-release', 'r_neverInstalled'])
    expect(started.refusal).toBeUndefined()
    expect(started.standings).toEqual(['compatible', 'compatible', 'unknown'])
  })
})
