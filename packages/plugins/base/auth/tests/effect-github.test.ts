import { servedAt } from '@qualy/api-kit/testkit'
import { createHash } from 'node:crypto'
import { createServer as createPlainServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { NodeHttpServer } from '@effect/platform-node'
import { sql } from 'kysely'
import { Effect, Exit, Layer, Redacted, Scope } from 'effect'
import { HttpRouter } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { createServer } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { chromium } from 'playwright'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { QUALY_IDENTITY_HEADER } from '@qualy/api-kit'
import { CURRENT_CLIENT_PROTOCOL, QUALY_CLIENT_PROTOCOL_HEADER } from '@qualy/release-contract'
import { identityKeyOf } from '@qualy/auth-contract/identity-key'
import { requestContext } from '@qualy/api-kit/request'
import { requestOriginGuard } from '@qualy/api-kit/origin'
import { Api } from '@qualy/api-kit/plugin'
import { AuthOutbound } from '@qualy/auth-contract/outbound'
import { loginDriversLayer, registerLoginDriver } from '@qualy/auth-contract/login'
import { sessionCookieName } from '@qualy/auth-contract/session'
import { apiHandlers as githubApiHandlers, driver as githubDriver } from '@qualy/plugin-auth-github'
import { authGithubApiGroup } from '@qualy/plugin-auth-github/api'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { sessionApiGroup } from '../src/api/session.ts'
import { hashSessionToken } from '../src/session.ts'
import { sessionApiHandlers } from '../src/server/http/session.ts'
import { makeOutbound } from '../src/server/outbound.ts'
import { entranceSecrets } from '../src/server/readiness.ts'
import { AuthConfig } from '../src/server/auth-config.ts'
import { layer as signInLayer } from '../src/server/sign-in.ts'
import { layer as sessionLayer, viewerLayer } from '../src/server/session.ts'
import { addressedTenantLayer } from '../src/server/tenancy.ts'
import { tenantOriginLayer } from '../src/server/public-origin.ts'
import { flowCookieNameFor } from '../src/server/session-cookie.ts'
import { authClosure } from './support/closure.ts'
import { reauthenticated } from './support/reauthenticated.ts'
import { authAuditLayer } from './support/audit.ts'
import { unusedEmailFlows } from './support/email-flows.ts'

// Signing in with a GitHub account and binding one, all the way through,
// against a GitHub that lives in this file.
//
// The fake does what GitHub does for this flow and checks what GitHub
// checks: a code is issued for one redirect address and one PKCE challenge,
// traded once, and only by the verifier whose digest is that challenge; the
// token it hands back answers one question, who it belongs to. Every account
// is made up.

const port = 3221
const origin = `http://127.0.0.1:${port}`
const base = `${origin}${QUALY_API_PREFIX}`

const api = Api.local(sessionApiGroup, authGithubApiGroup)

interface Grant {
  readonly redirectUri: string
  readonly challenge: string
  readonly account: { id: number; login: string }
}

const github = {
  server: undefined as Server | undefined,
  url: '',
  codes: new Map<string, Grant>(),
  tokens: new Map<string, { id: number; login: string }>(),
  seen: [] as string[],
  mode: 'normal' as 'normal' | 'token-down' | 'user-down',
  next: 1,
  /** what the person's browser would bring back from the authorize page */
  authorize(away: URL, account: { id: number; login: string }) {
    const code = `code-${github.next++}`
    github.codes.set(code, {
      redirectUri: away.searchParams.get('redirect_uri')!,
      challenge: away.searchParams.get('code_challenge')!,
      account,
    })
    const back = new URL(away.searchParams.get('redirect_uri')!)
    back.searchParams.set('code', code)
    back.searchParams.set('state', away.searchParams.get('state')!)
    return back.toString()
  },
}

const reply = (response: import('node:http').ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

let scope: Scope.Closeable
let db: Awaited<ReturnType<typeof createTestContext>>
let providerId: string
let tenantId: string
let ada: string
let lin: string

const probeInfra = () => databaseFor(db.url, { migrations: 'off', entities: authClosure })
const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

beforeAll(async () => {
  if (!postgresAvailable) return
  github.server = createPlainServer((request, response) => {
    let body = ''
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://github.invalid')
      github.seen.push(`${request.method} ${url.pathname}`)
      if (url.pathname === '/login/oauth/access_token') {
        if (github.mode === 'token-down') return reply(response, 500, {})
        const form = new URLSearchParams(body)
        const grant = github.codes.get(form.get('code') ?? '')
        github.codes.delete(form.get('code') ?? '')
        const verifier = form.get('code_verifier') ?? ''
        const digest = createHash('sha256').update(verifier).digest('base64url')
        if (
          grant === undefined ||
          form.get('client_id') !== 'client-1' ||
          form.get('client_secret') !== 'shh-secret' ||
          form.get('redirect_uri') !== grant.redirectUri ||
          digest !== grant.challenge
        ) {
          return reply(response, 200, { error: 'bad_verification_code' })
        }
        const token = `gho_${github.next++}`
        github.tokens.set(token, grant.account)
        return reply(response, 200, { access_token: token, token_type: 'bearer', scope: '' })
      }
      if (url.pathname === '/api/v3/user') {
        if (github.mode === 'user-down') return reply(response, 502, {})
        const token = (request.headers.authorization ?? '').replace(/^Bearer /, '')
        const account = github.tokens.get(token)
        if (account === undefined || request.headers['user-agent'] === undefined) {
          return reply(response, 401, { message: 'Bad credentials' })
        }
        return reply(response, 200, { id: account.id, login: account.login })
      }
      reply(response, 404, {})
    })
  })
  await new Promise<void>((done) => github.server!.listen(0, '127.0.0.1', done))
  github.url = `http://127.0.0.1:${(github.server.address() as AddressInfo).port}`

  db = await createTestContext('effect-github')
  const infra = databaseFor(db.url, { entities: authClosure })
  const authConfig = Layer.succeed(
    AuthConfig,
    AuthConfig.of({
      sessionTtlSeconds: 3600,
      secureCookies: false,
      sessionCookieName,
      addresses: { base: new URL(origin), atIp: 'law' },
    }),
  )
  const signIn = signInLayer.pipe(
    Layer.provide(captchaLayer),
    Layer.provide(secretsLayer),
    Layer.provide(Layer.mergeAll(addressedTenantLayer, tenantOriginLayer)),
    Layer.provide(authAuditLayer),
    Layer.provide(
      Layer.mergeAll(
        infra,
        authConfig,
        registerLoginDriver(githubDriver, '@qualy/plugin-auth-github').pipe(
          Layer.provideMerge(loginDriversLayer),
        ),
      ),
    ),
  )
  const outbound = Layer.succeed(
    AuthOutbound,
    makeOutbound({ requireHttps: false, allowLoopback: true, privateAllowlist: [] }),
  )
  const middleware = Layer.mergeAll(sessionLayer, viewerLayer).pipe(
    Layer.provide(Layer.mergeAll(infra, authConfig)),
  )
  const handlers = Layer.mergeAll(sessionApiHandlers, githubApiHandlers).pipe(
    Layer.provide(middleware),
  )
  const application = HttpRouter.serve(HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)), {
    middleware: (app) => requestContext({ addresses: servedAt('law') })(requestOriginGuard()(app)),
  }).pipe(
    Layer.provide(signIn),
    Layer.provide(unusedEmailFlows),
    Layer.provide(outbound),
    Layer.provide(NodeHttpServer.layer(createServer, { port })),
    Layer.provide(infra),
  )
  scope = await Effect.runPromise(Scope.make())
  await Effect.runPromise(Layer.buildWithScope(application, scope))

  const seeded = await Effect.runPromise(
    Effect.gen(function* () {
      const tenant = one<{ id: string }>(
        yield* runSql(
          sql`insert into tenants (slug, name) values ('law','Law School') returning id`,
        ),
      ).id
      const orgType = one<{ id: string }>(
        yield* runSql(
          sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
        ),
      ).id
      const node = one<{ id: string }>(
        yield* runSql(sql`
          insert into org_nodes (tenant_id, org_type_id, name, path, depth)
          values (${tenant}, ${orgType}, 'Root', 'r', 0) returning id`),
      ).id
      const type = one<{ id: string }>(
        yield* runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode)
          values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`),
      ).id
      const person = (name: string, email: string) =>
        Effect.map(
          runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email)
            values (${tenant}, ${name}, ${type}, ${node}, ${email}) returning id`),
          (result) => one<{ id: string }>(result).id,
        )
      const adaId = yield* person('Ada', 'ada@school.edu')
      const linId = yield* person('Lin', 'lin@school.edu')
      const door = one<{ id: string }>(
        yield* runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, enabled, sort_order, config)
          values (${tenant}, 'hub', 'github', 'GitHub', true, 1,
                  ${JSON.stringify({ clientId: 'client-1', enterpriseUrl: github.url })}::jsonb)
          returning id`),
      ).id
      const otherDoor = one<{ id: string }>(
        yield* runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, enabled, sort_order, config)
          values (${tenant}, 'other-hub', 'github', 'Other GitHub', true, 2,
                  ${JSON.stringify({ clientId: 'client-1', enterpriseUrl: github.url })}::jsonb)
          returning id`),
      ).id
      const secrets = yield* Secrets
      yield* secrets.put(
        { ...entranceSecrets(tenant, door), key: 'clientSecret' },
        Redacted.make('shh-secret'),
      )
      yield* secrets.put(
        { ...entranceSecrets(tenant, otherDoor), key: 'clientSecret' },
        Redacted.make('shh-secret'),
      )
      return { tenant, door, adaId, linId }
    }).pipe(Effect.provide(secretsLayer.pipe(Layer.provideMerge(probeInfra())))),
  )
  providerId = seeded.door
  tenantId = seeded.tenant
  ada = seeded.adaId
  lin = seeded.linId
}, 120_000)

afterAll(async () => {
  if (!postgresAvailable) return
  await Effect.runPromise(Scope.close(scope, Exit.void))
  github.server?.closeAllConnections()
  await new Promise<void>((done) => github.server?.close(() => done()))
  await db.dispose()
})

beforeEach(async () => {
  if (!postgresAvailable) return
  github.mode = 'normal'
  github.seen.length = 0
  await Effect.runPromise(
    runSql(sql`delete from auth_rate_limit_buckets`).pipe(Effect.provide(probeInfra())),
  )
})

let tokens = 0
/** a session for somebody, as a cookie a browser would send */
const signedIn = async (userId: string, recently = true) => {
  const token = `test-session-${++tokens}-${userId}`
  await Effect.runPromise(
    Effect.gen(function* () {
      const opened = yield* runSql<{ id: string }>(sql`
        insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
        select tenant_id, id, ${providerId}, ${hashSessionToken(token)}, now() + interval '1 day'
          from users where id = ${userId}
        returning id`)
      // it showed it is theirs a moment ago, unless asked for one that has not
      if (recently) yield* reauthenticated(opened.rows[0]!.id)
    }).pipe(Effect.provide(probeInfra())),
  )
  return `${sessionCookieName}=${token}`
}

const visit = (url: string, cookie?: string) =>
  fetch(url, { redirect: 'manual', ...(cookie === undefined ? {} : { headers: { cookie } }) })

/** the flow cookie a start route set, as the browser sends it back */
const flowCookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .findLast((cookie) => cookie.startsWith(`${flowCookieNameFor(false)}=`))
    ?.split(';')[0]

const prepare = (cookie: string, declared?: string) =>
  fetch(`${base}/auth/session/binding-preparations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      ...(declared
        ? {
            [QUALY_IDENTITY_HEADER]: declared,
            [QUALY_CLIENT_PROTOCOL_HEADER]: String(CURRENT_CLIENT_PROTOCOL),
          }
        : {}),
    },
    body: JSON.stringify({ providerId }),
  })

const depart = async (query = '', cookie?: string) => {
  let carried = cookie
  if (query.includes('intent=bind') && cookie !== undefined) {
    const prepared = await prepare(cookie)
    if (!prepared.ok) return { response: prepared, away: new URL(origin), browser: cookie }
    carried = [cookie, flowCookieOf(prepared)].filter(Boolean).join('; ')
  }
  const response = await fetch(`${base}/auth/github/hub/start${query}`, {
    redirect: 'manual',
    headers: { ...(carried ? { cookie: carried } : {}), 'sec-fetch-site': 'same-origin' },
  })
  const flow = flowCookieOf(response)
  return {
    response,
    away: new URL(response.headers.get('location') ?? '', origin),
    /** what the browser that set out carries on the way back */
    browser: [cookie, flow].filter((part) => part !== undefined).join('; '),
  }
}

const landing = (response: Response) => {
  const location = new URL(response.headers.get('location') ?? '', origin)
  return { path: location.pathname, code: location.searchParams.get('error') }
}

const bindingsOf = (userId: string) =>
  Effect.runPromise(
    runSql<{ subject: string; display_label: string | null; revoked: boolean }>(sql`
      select subject, display_label, revoked_at is not null as revoked
        from user_auth_bindings where user_id = ${userId} and auth_provider_id = ${providerId}`).pipe(
      Effect.map((result) => result.rows),
      Effect.provide(probeInfra()),
    ),
  )

describe.runIf(postgresAvailable)('a GitHub account', () => {
  it('rejects a binding started by a document whose shared session changed', async () => {
    const a = await signedIn(ada)
    const b = await signedIn(lin)
    const declaredA = identityKeyOf({ tenantId, userId: ada })
    const wrong = await prepare(b, declaredA)
    expect(wrong.status).toBe(409)
    expect(
      wrong.headers.getSetCookie().some((value) => value.startsWith(flowCookieNameFor(false))),
    ).toBe(false)
    const prepared = await prepare(a, declaredA)
    expect(prepared.status).toBe(200)
    const flow = flowCookieOf(prepared)
    expect(flow).toBeDefined()
    const start = await fetch(`${base}/auth/github/hub/start?intent=bind`, {
      redirect: 'manual',
      headers: { cookie: `${b}; ${flow}`, 'sec-fetch-site': 'same-origin' },
    })
    expect(landing(start).code).toBe('AUTH_FLOW_REJECTED')
    const replay = await fetch(`${base}/auth/github/hub/start?intent=bind`, {
      redirect: 'manual',
      headers: { cookie: `${a}; ${flow}`, 'sec-fetch-site': 'same-origin' },
    })
    expect(landing(replay).code).toBe('AUTH_FLOW_REJECTED')
    expect(await bindingsOf(ada)).toEqual([])
    expect(await bindingsOf(lin)).toEqual([])
  })

  it('does not consume a preparation for a cross-site navigation', async () => {
    const cookie = await signedIn(ada)
    const prepared = await prepare(cookie, identityKeyOf({ tenantId, userId: ada }))
    const flow = flowCookieOf(prepared)
    for (const site of ['cross-site', 'same-site']) {
      const blocked = await fetch(`${base}/auth/github/hub/start?intent=bind`, {
        redirect: 'manual',
        headers: { cookie: `${cookie}; ${flow}`, 'sec-fetch-site': site },
      })
      expect(landing(blocked).code).toBe('AUTH_FLOW_REJECTED')
    }
    for (const referer of [undefined, 'https://elsewhere.example/']) {
      const blocked = await fetch(`${base}/auth/github/hub/start?intent=bind`, {
        redirect: 'manual',
        headers: { cookie: `${cookie}; ${flow}`, ...(referer ? { referer } : {}) },
      })
      expect(landing(blocked).code).toBe('AUTH_FLOW_REJECTED')
    }
    const accepted = await fetch(`${base}/auth/github/hub/start?intent=bind`, {
      redirect: 'manual',
      headers: { cookie: `${cookie}; ${flow}`, referer: `${origin}/account/logins` },
    })
    expect(accepted.status).toBe(302)
  })

  it('rejects cross-origin preparation before issuing a flow', async () => {
    const cookie = await signedIn(ada)
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { origin: 'https://elsewhere.example' },
    ]) {
      const response = await fetch(`${base}/auth/session/binding-preparations`, {
        method: 'POST',
        headers: { ...headers, cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ providerId }),
      })
      expect(response.status).toBe(403)
      expect(flowCookieOf(response)).toBeUndefined()
    }
  })

  it('allows only one concurrent use of the prepared binding', async () => {
    const cookie = await signedIn(ada)
    const prepared = await prepare(cookie, identityKeyOf({ tenantId, userId: ada }))
    const flow = flowCookieOf(prepared)
    const start = () =>
      fetch(`${base}/auth/github/hub/start?intent=bind`, {
        redirect: 'manual',
        headers: { cookie: `${cookie}; ${flow}`, 'sec-fetch-site': 'same-origin' },
      })
    const results = await Promise.all([start(), start()])
    expect(results.map((response) => response.status).sort((a, b) => a - b)).toEqual([302, 303])
    expect(landing(results.find((response) => response.status === 303)!).code).toBe(
      'AUTH_FLOW_REJECTED',
    )
  })

  it('does not accept a preparation for a different provider', async () => {
    const cookie = await signedIn(ada)
    const prepared = await prepare(cookie, identityKeyOf({ tenantId, userId: ada }))
    const response = await fetch(`${base}/auth/github/other-hub/start?intent=bind`, {
      redirect: 'manual',
      headers: { cookie: `${cookie}; ${flowCookieOf(prepared)}`, 'sec-fetch-site': 'same-origin' },
    })
    expect(landing(response).code).toBe('AUTH_FLOW_REJECTED')
  })

  it('starts a prepared binding through a real browser navigation', async () => {
    const cookie = await signedIn(ada)
    const browser = await chromium.launch({ headless: true })
    try {
      const context = await browser.newContext()
      await context.addCookies([
        { name: sessionCookieName, value: cookie.split('=')[1]!, url: origin },
      ])
      const page = await context.newPage()
      await page.goto(`${origin}/`)
      const preparedStatus = await page.evaluate(
        async ({ base, providerId, identity, protocol }) => {
          const result = await fetch(`${base}/auth/session/binding-preparations`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-qualy-identity': identity,
              'x-qualy-client-protocol': protocol,
            },
            body: JSON.stringify({ providerId }),
          })
          return result.status
        },
        {
          base,
          providerId,
          identity: identityKeyOf({ tenantId, userId: ada }),
          protocol: String(CURRENT_CLIENT_PROTOCOL),
        },
      )
      expect(preparedStatus).toBe(200)
      const preparationCookie = (await context.cookies(origin)).find(
        (item) => item.name === flowCookieNameFor(false),
      )?.value
      expect(preparationCookie).toBeTruthy()
      const start = page.waitForRequest((request) =>
        request.url().includes('/auth/github/hub/start'),
      )
      await Promise.all([
        page.waitForURL(`${github.url}/**`),
        page.evaluate(
          `location.assign(${JSON.stringify(`${base}/auth/github/hub/start?intent=bind`)})`,
        ),
      ])
      expect((await (await start).allHeaders())['sec-fetch-site']).toBe('same-origin')
      const cookies = await context.cookies(origin)
      const startedCookie = cookies.find((item) => item.name === flowCookieNameFor(false))?.value
      expect(startedCookie).toBeTruthy()
      expect(startedCookie).not.toBe(preparationCookie)
    } finally {
      await browser.close()
    }
  })
  it('goes to GitHub with a challenge and no scope, and signs in nobody it does not know', async () => {
    const { response, away, browser } = await depart()
    expect(response.status).toBe(302)
    expect(away.origin + away.pathname).toBe(`${github.url}/login/oauth/authorize`)
    expect(away.searchParams.get('client_id')).toBe('client-1')
    expect(away.searchParams.get('code_challenge_method')).toBe('S256')
    expect(away.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(away.searchParams.get('redirect_uri')).toBe(`${base}/auth/github/hub/callback`)
    expect(away.searchParams.get('scope')).toBeNull()

    const back = await visit(github.authorize(away, { id: 1024, login: 'ada-dev' }), browser)
    expect(landing(back)).toEqual({ path: '/login', code: 'AUTH_EXTERNAL_ACCOUNT_UNBOUND' })
    expect(await bindingsOf(ada)).toEqual([])
  })

  it('is bound by whoever began the bind, and then signs them in under its new name', async () => {
    const cookie = await signedIn(ada)
    const bind = await depart(
      `?intent=bind&returnTo=${encodeURIComponent('/account/logins')}`,
      cookie,
    )
    expect(bind.response.status).toBe(302)
    const bound = await visit(
      github.authorize(bind.away, { id: 1024, login: 'ada-dev' }),
      bind.browser,
    )
    expect(bound.status).toBe(303)
    expect(bound.headers.get('location')).toBe('/account/logins')
    expect(await bindingsOf(ada)).toEqual([
      { subject: '1024', display_label: 'ada-dev', revoked: false },
    ])

    const login = await depart('?returnTo=%2Fassessment')
    const back = await visit(
      github.authorize(login.away, { id: 1024, login: 'ada-renamed' }),
      login.browser,
    )
    expect(back.status).toBe(303)
    expect(back.headers.get('location')).toBe('/assessment')
    expect(back.headers.get('set-cookie')).toContain(`${sessionCookieName}=`)
    expect(back.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^qualy_session_notice=1;/),
    )
    // the name is whatever the account is called now
    expect((await bindingsOf(ada))[0]!.display_label).toBe('ada-renamed')

    // the same account for somebody else, and a second account for Ada
    const lins = await depart(
      `?intent=bind&returnTo=${encodeURIComponent('/account/logins')}`,
      await signedIn(lin),
    )
    const taken = await visit(
      github.authorize(lins.away, { id: 1024, login: 'ada-renamed' }),
      lins.browser,
    )
    expect(landing(taken)).toEqual({ path: '/account/logins', code: 'AUTH_BINDING_SUBJECT_TAKEN' })
    const again = await depart(
      `?intent=bind&returnTo=${encodeURIComponent('/account/logins')}`,
      cookie,
    )
    const second = await visit(
      github.authorize(again.away, { id: 2048, login: 'ada-alt' }),
      again.browser,
    )
    expect(landing(second)).toEqual({ path: '/account/logins', code: 'AUTH_BINDING_ALREADY_BOUND' })
  })

  it('binds nothing when the way back arrives in a browser that did not set out', async () => {
    // Lin sets out to bind and sends the address GitHub returned to somebody
    // else, who is signed in as themselves and whose GitHub account it names
    const bind = await depart(
      `?intent=bind&returnTo=${encodeURIComponent('/account/logins')}`,
      await signedIn(lin),
    )
    const elsewhere = await visit(
      github.authorize(bind.away, { id: 4096, login: 'ada-other' }),
      await signedIn(ada),
    )
    const subjects = async (userId: string) =>
      (await bindingsOf(userId)).map((binding) => binding.subject)
    expect(landing(elsewhere).code).toBe('AUTH_FLOW_REJECTED')
    expect(await subjects(ada)).not.toContain('4096')
    expect(await subjects(lin)).not.toContain('4096')
    // and the way back is spent, even for the browser that set out
    const late = await visit(
      github.authorize(bind.away, { id: 4096, login: 'ada-other' }),
      bind.browser,
    )
    expect(landing(late).code).toBe('AUTH_FLOW_REJECTED')
    expect(await subjects(lin)).not.toContain('4096')
  })

  it('requires recent authentication before preparing a binding', async () => {
    const response = await prepare(await signedIn(ada, false))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({
      _tag: 'AUTH_REAUTHENTICATION_REQUIRED',
    })
  })

  it('keeps a refused bind on this site when the return path is ambiguous', async () => {
    const response = await visit(
      `${base}/auth/github/hub/start?intent=bind&returnTo=${encodeURIComponent('/.//elsewhere.example/path')}`,
      await signedIn(ada),
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('/login?error=AUTH_FLOW_REJECTED')
  })

  it('binds nobody for a visitor who is not signed in', async () => {
    const { response } = await depart('?intent=bind')
    expect(landing(response)).toEqual({ path: '/login', code: 'AUTH_REQUIRED' })
    expect(github.seen).toEqual([])
  })

  it('is refused on a verifier that does not match, a state nobody issued, or a person who turned back', async () => {
    const first = await depart()
    const second = await depart()
    // a code issued for the second departure's challenge, brought back on the first
    const crossed = new URL(github.authorize(second.away, { id: 1024, login: 'ada-dev' }))
    crossed.searchParams.set('state', first.away.searchParams.get('state')!)
    expect(landing(await visit(crossed.toString(), first.browser)).code).toBe(
      'AUTH_GITHUB_REJECTED',
    )

    const forged = await visit(`${base}/auth/github/hub/callback?code=x&state=nobody`)
    expect(landing(forged).code).toBe('AUTH_FLOW_REJECTED')
    // however long the values, the person lands on the sign-in page with a reason
    const long = await visit(
      `${base}/auth/github/hub/callback?code=${'c'.repeat(4000)}&state=${'s'.repeat(4000)}`,
    )
    expect(long.status).toBe(303)
    expect(landing(long)).toEqual({ path: '/login', code: 'AUTH_FLOW_REJECTED' })

    const third = await depart()
    const declined = await visit(
      `${base}/auth/github/hub/callback?error=access_denied&state=${third.away.searchParams.get('state')}`,
      third.browser,
    )
    expect(landing(declined).code).toBe('AUTH_GITHUB_REJECTED')
  })

  it('says GitHub is away when it cannot trade the code or name the account', async () => {
    github.mode = 'token-down'
    const first = await depart()
    expect(
      landing(await visit(github.authorize(first.away, { id: 1024, login: 'x' }), first.browser))
        .code,
    ).toBe('AUTH_GITHUB_UNAVAILABLE')
    github.mode = 'user-down'
    const second = await depart()
    expect(
      landing(await visit(github.authorize(second.away, { id: 1024, login: 'x' }), second.browser))
        .code,
    ).toBe('AUTH_GITHUB_UNAVAILABLE')
  })

  it('keeps no token anywhere', async () => {
    const { away, browser } = await depart()
    await visit(github.authorize(away, { id: 1024, login: 'ada-dev' }), browser)
    const kept = await Effect.runPromise(
      runSql<{ found: number }>(sql`
        select (select count(*) from session_auth_grants where kind not like 'qualy:%')
             + (select count(*) from sign_in_events where user_agent like '%gho_%')::int as found`).pipe(
        Effect.provide(probeInfra()),
      ),
    )
    expect(Number(kept.rows[0]!.found)).toBe(0)
  })
})
