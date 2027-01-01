import { servedAt } from '@qualy/api-kit/testkit'
import { webcrypto } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { NodeHttpServer } from '@effect/platform-node'
import { Effect, Exit, Layer, Redacted, Scope } from 'effect'
import { HttpRouter } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { type RawBuilder, sql } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/plugin'
import { requestContext } from '@qualy/api-kit/request'
import { PeopleChangeCatalog } from '@qualy/auth-contract/changes'
import { registerLoginDriver } from '@qualy/auth-contract/login'
import { AuthOutbound } from '@qualy/auth-contract/outbound'
import { apiHandlers as casApiHandlers, driver as casDriver } from '@qualy/plugin-auth-cas'
import { authCasApiGroup } from '@qualy/plugin-auth-cas/api'
import { apiHandlers as githubApiHandlers, driver as githubDriver } from '@qualy/plugin-auth-github'
import { authGithubApiGroup } from '@qualy/plugin-auth-github/api'
import { apiHandlers as oidcApiHandlers, driver as oidcDriver } from '@qualy/plugin-auth-oidc'
import { authOidcApiGroup } from '@qualy/plugin-auth-oidc/api'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { memoryMailBackend } from '@qualy/plugin-mail/testkit'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { identityApiGroup } from '../src/api.ts'
import { identityApiHandlers } from '../src/server/http/identity.ts'
import { makeOutbound } from '../src/server/outbound.ts'
import { entranceSecrets } from '../src/server/readiness.ts'
import { flowCookieNameFor } from '../src/server/session-cookie.ts'
import { layer as sessionLayer, viewerLayer } from '../src/server/session.ts'
import { hashSessionToken } from '../src/session.ts'
import { authClosure } from './support/closure.ts'
import { one, passwordDoor, seed, stack } from './support/email-accounts.ts'

// A way in tried by whoever administers it, before anybody else has to: out to
// the other side and back with an account of their own, whether or not the
// entrance is in service. It goes the way a sign-in goes and says how far it
// got; what it must never do is let anybody in, or be read by anybody else.
//
// The other sides live in this file and are no stricter than they need to be:
// what each protocol checks is the business of the driver's own suite.

const port = 3239
const origin = `http://127.0.0.1:${port}`
const base = `${origin}${QUALY_API_PREFIX}`

const other = {
  server: undefined as Server | undefined,
  url: '',
  /** what the CAS server says of the one ticket there is */
  cas: 'ada' as 'ada' | 'nobody' | 'unnamed' | 'refused' | 'down' | 'garbage',
  hub: { id: 1024, login: 'ada-dev' },
  op: 'normal' as 'normal' | 'down',
  keys: undefined as webcrypto.CryptoKeyPair | undefined,
  nonce: '',
}
const b64url = (value: string | Uint8Array) => Buffer.from(value).toString('base64url')
const casAnswer = (inner: string) =>
  `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">${inner}</cas:serviceResponse>`
const CAS_ANSWERS: Record<typeof other.cas, string> = {
  ada: casAnswer(
    '<cas:authenticationSuccess><cas:user>ada</cas:user><cas:attributes><cas:id_number>20990001</cas:id_number><cas:ou>Physics</cas:ou><cas:ou>Library</cas:ou></cas:attributes></cas:authenticationSuccess>',
  ),
  nobody: casAnswer(
    '<cas:authenticationSuccess><cas:user>zed</cas:user><cas:attributes><cas:id_number>999</cas:id_number></cas:attributes></cas:authenticationSuccess>',
  ),
  unnamed: casAnswer(
    '<cas:authenticationSuccess><cas:user>ada</cas:user><cas:attributes><cas:uid>20990001</cas:uid></cas:attributes></cas:authenticationSuccess>',
  ),
  refused: casAnswer(
    '<cas:authenticationFailure code="INVALID_SERVICE">not this one</cas:authenticationFailure>',
  ),
  garbage: '<cas:serviceResponse><unclosed>',
  down: '',
}

const answerFor = async (path: string): Promise<{ status: number; type: string; body: string }> => {
  const json = (body: unknown, status = 200) => ({
    status,
    type: 'application/json',
    body: JSON.stringify(body),
  })
  if (path.startsWith('/cas/')) {
    return other.cas === 'down'
      ? { status: 503, type: 'text/plain', body: '' }
      : { status: 200, type: 'application/xml', body: CAS_ANSWERS[other.cas] }
  }
  if (path === '/login/oauth/access_token') return json({ access_token: 'gho_1' })
  if (path === '/api/v3/user') return json(other.hub)
  if (other.op === 'down') return json({}, 503)
  if (path === '/.well-known/openid-configuration') {
    return json({
      issuer: other.url,
      authorization_endpoint: `${other.url}/authorize`,
      token_endpoint: `${other.url}/token`,
      jwks_uri: `${other.url}/jwks`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
    })
  }
  if (path === '/jwks') {
    const jwk = await webcrypto.subtle.exportKey('jwk', other.keys!.publicKey)
    return json({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] })
  }
  if (path === '/token') {
    const now = Math.floor(Date.now() / 1000)
    const body = [
      { alg: 'RS256', typ: 'JWT', kid: 'k1' },
      {
        iss: other.url,
        aud: 'client-1',
        iat: now,
        exp: now + 300,
        nonce: other.nonce,
        sub: 'sub-ada',
        name: 'Ada',
        groups: ['staff', 'library'],
      },
    ]
      .map((part) => b64url(JSON.stringify(part)))
      .join('.')
    const signature = await webcrypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      other.keys!.privateKey,
      new TextEncoder().encode(body),
    )
    return json({
      access_token: 'at-1',
      token_type: 'Bearer',
      id_token: `${body}.${b64url(new Uint8Array(signature))}`,
    })
  }
  return json({}, 404)
}

let scope: Scope.Closeable
let db: Awaited<ReturnType<typeof createTestContext>>
let people: Awaited<ReturnType<typeof seed>>
let doors: Record<'campus' | 'elsewhere' | 'hub' | 'op' | 'unfinished', string>

const probe = (query: RawBuilder<unknown>) =>
  Effect.runPromise(
    runSql(query).pipe(
      Effect.map((result) => result.rows),
      Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure })),
    ),
  )

beforeAll(async () => {
  if (!postgresAvailable) return
  other.keys = await webcrypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  other.server = createServer((request, response) => {
    request.resume()
    request.on('end', () => {
      void answerFor(new URL(request.url ?? '/', 'http://other.invalid').pathname).then(
        ({ status, type, body }) => {
          response.writeHead(status, { 'content-type': type })
          response.end(body)
        },
      )
    })
  })
  await new Promise<void>((done) => other.server!.listen(0, '127.0.0.1', done))
  other.url = `http://127.0.0.1:${(other.server.address() as AddressInfo).port}`

  db = await createTestContext('login-trials')
  people = await seed(db.url)
  const services = stack(
    db.url,
    memoryMailBackend().backend,
    captchaLayer,
    [],
    origin,
    Layer.mergeAll(
      passwordDoor,
      registerLoginDriver(casDriver),
      registerLoginDriver(githubDriver),
      registerLoginDriver(oidcDriver),
    ),
  )
  const handlers = Layer.mergeAll(
    identityApiHandlers,
    casApiHandlers,
    githubApiHandlers,
    oidcApiHandlers,
  ).pipe(Layer.provide(Layer.mergeAll(sessionLayer, viewerLayer).pipe(Layer.provide(services))))
  const application = HttpRouter.serve(
    HttpApiBuilder.layer(
      Api.local(identityApiGroup, authCasApiGroup, authGithubApiGroup, authOidcApiGroup),
    ).pipe(Layer.provide(handlers)),
    { middleware: requestContext({ addresses: servedAt('law') }) },
  ).pipe(
    Layer.provide(Layer.succeed(PeopleChangeCatalog, { effectsOf: () => Effect.succeed([]) })),
    Layer.provide(
      Layer.succeed(
        AuthOutbound,
        makeOutbound({ requireHttps: false, allowLoopback: true, privateAllowlist: [] }),
      ),
    ),
    Layer.provide(services),
    Layer.provide(NodeHttpServer.layer(createServer, { port })),
  )
  scope = await Effect.runPromise(Scope.make())
  await Effect.runPromise(Layer.buildWithScope(application, scope))

  doors = await Effect.runPromise(
    Effect.gen(function* () {
      const secrets = yield* Secrets
      const door = Effect.fnUntraced(function* (
        code: string,
        type: string,
        config: Record<string, unknown>,
      ) {
        // every one of them out of service
        const { id } = one<{ id: string }>(
          yield* runSql(sql`
            insert into auth_providers (tenant_id, code, type, name, enabled, sort_order, config)
            values (${people.tenant}, ${code}, ${type}, ${code}, false, 1, ${JSON.stringify(config)}::jsonb)
            returning id`),
        )
        if (type !== 'cas') {
          yield* secrets.put(
            { ...entranceSecrets(people.tenant, id), key: 'clientSecret' },
            Redacted.make('shh-secret'),
          )
        }
        return id
      })
      const campus = {
        serverUrl: `${other.url}/cas`,
        identitySource: 'attribute',
        identityAttribute: 'id_number',
      }
      yield* runSql(sql`update users set business_no = '20990001' where id = ${people.ada}`)
      const role = one<{ id: string }>(
        yield* runSql(sql`
          insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
          values (${people.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
          returning id`),
      ).id
      for (const userId of [people.admin, people.ada]) {
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id)
          values (${people.tenant}, ${userId}, ${role})`)
      }
      return {
        campus: yield* door('campus', 'cas', campus),
        elsewhere: yield* door('elsewhere', 'cas', campus),
        unfinished: yield* door('unfinished', 'cas', {}),
        hub: yield* door('hub', 'github', { clientId: 'client-1', enterpriseUrl: other.url }),
        op: yield* door('op', 'oidc', { clientId: 'client-1', issuer: other.url }),
      }
    }).pipe(
      Effect.provide(
        secretsLayer.pipe(
          Layer.provideMerge(databaseFor(db.url, { migrations: 'off', entities: authClosure })),
        ),
      ),
    ),
  )
}, 120_000)

afterAll(async () => {
  if (!postgresAvailable) return
  await Effect.runPromise(Scope.close(scope, Exit.void))
  other.server?.closeAllConnections()
  await new Promise<void>((done) => other.server?.close(() => done()))
  await db.dispose()
})

beforeEach(async () => {
  if (!postgresAvailable) return
  other.cas = 'ada'
  other.op = 'normal'
  await probe(sql`delete from auth_rate_limit_buckets`)
})

let sessions = 0
/** a session of somebody's, as the cookie their browser carries */
const signedIn = async (userId: string) => {
  const token = `trial-session-${String((sessions += 1))}`
  await probe(sql`
    insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
    values (${people.tenant}, ${userId}, ${people.local}, ${hashSessionToken(token)}, now() + interval '1 day')`)
  return `qualy_session=${token}`
}
const cookieOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0]
const flowCookieOf = (response: Response) => cookieOf(response, flowCookieNameFor(false))

const begin = (doorId: string, cookie: string) =>
  fetch(`${base}/auth/providers/${doorId}/trials`, { method: 'POST', headers: { cookie } })
/** out to the other side, as far as the address the browser is sent to */
const depart = async (doorId: string, cookie: string) => {
  const begun = await begin(doorId, cookie)
  expect(begun.status).toBe(200)
  const { href } = (await begun.json()) as { href: string }
  const response = await fetch(`${origin}${href}`, {
    redirect: 'manual',
    headers: { cookie: `${cookie}; ${flowCookieOf(begun)}`, 'sec-fetch-site': 'same-origin' },
  })
  return {
    response,
    away: new URL(response.headers.get('location')!, origin),
    browser: [cookie, flowCookieOf(response)].filter(Boolean).join('; '),
  }
}
const visit = (url: string, cookie: string) =>
  fetch(url, { redirect: 'manual', headers: { cookie } })
const landing = (response: Response) => new URL(response.headers.get('location')!, origin)
/** what a trial found, read where the browser landed */
const readAt = (landed: URL, cookie: string) => {
  expect(landed.pathname).toBe('/organization/login-methods')
  const { provider, trial } = Object.fromEntries(landed.searchParams)
  return fetch(`${base}/auth/providers/${provider}/trials/${trial}`, { headers: { cookie } })
}
const found = async (response: Response, cookie: string) => {
  const read = await readAt(landing(response), cookie)
  expect(read.status).toBe(200)
  return (await read.json()) as Record<string, unknown>
}
/** the whole way through the campus door, with the ticket it hands back */
const tryCampus = async (cookie: string, ticket: string | null = 'ST-1-synthetic') => {
  const { away, browser } = await depart(doors.campus, cookie)
  const service = away.searchParams.get('service')!
  return visit(ticket === null ? service : `${service}&ticket=${ticket}`, browser)
}
const traces = async () => ({
  sessions: (await probe(sql`select id from sessions`)).length,
  attempts: (await probe(sql`select id from sign_in_events`)).length,
})

describe.runIf(postgresAvailable)('trying a way in', () => {
  it('goes the whole way with one out of service, and leaves nothing behind it', async () => {
    const cookie = await signedIn(people.admin)
    const before = await traces()
    const { response, away, browser } = await depart(doors.campus, cookie)
    expect(response.status).toBe(302)
    expect(away.origin + away.pathname).toBe(`${other.url}/cas/login`)
    const back = await visit(`${away.searchParams.get('service')!}&ticket=ST-1-synthetic`, browser)
    expect(back.status).toBe(303)
    // whose session it is stays as it was
    expect(cookieOf(back, 'qualy_session')).toBeUndefined()
    expect(await found(back, cookie)).toEqual({
      triedAt: expect.any(String),
      at: 'person',
      reason: null,
      detail: null,
      tookMs: expect.any(Number),
      told: [
        { name: 'user', value: 'ada' },
        { name: 'id_number', value: '20990001' },
        { name: 'ou', value: 'Physics, Library' },
      ],
      finds: 'businessNo',
      by: '20990001',
      person: { id: people.ada, displayName: 'Ada', businessNo: '20990001' },
    })
    expect(await traces()).toEqual(before)
    // to everybody else the door is as closed as it was
    const shut = await visit(`${base}/auth/cas/campus/start`, cookie)
    expect(landing(shut).searchParams.get('error')).toBe('AUTH_METHOD_UNAVAILABLE')
  })

  it('says where it ended, and what the other side had to say', async () => {
    const cookie = await signedIn(people.admin)
    const cases = [
      [null, 'ada', { at: 'return', reason: 'external-rejected', detail: null, tookMs: null }],
      [
        'ST-1-x',
        'refused',
        { at: 'proof', reason: 'external-rejected', detail: 'INVALID_SERVICE' },
      ],
      ['ST-1-x', 'down', { at: 'proof', reason: 'external-unavailable', detail: 'status:503' }],
      ['ST-1-x', 'garbage', { at: 'proof', reason: 'external-invalid', detail: null }],
      ['ST-1-x', 'nobody', { at: 'person', reason: 'user-not-found', by: '999', person: null }],
      // the attribute it was told to read is not there; what is there says so
      [
        'ST-1-x',
        'unnamed',
        {
          at: 'person',
          reason: 'user-not-found',
          by: null,
          told: [
            { name: 'user', value: 'ada' },
            { name: 'uid', value: '20990001' },
          ],
        },
      ],
    ] as const
    for (const [ticket, answer, expected] of cases) {
      other.cas = answer
      expect(await found(await tryCampus(cookie, ticket), cookie)).toMatchObject(expected)
    }
    expect((await traces()).attempts).toBe(0)
  })

  it('says what would keep the person it names out', async () => {
    const cookie = await signedIn(people.admin)
    const outcome = async () => {
      const { reason, person } = await found(await tryCampus(cookie), cookie)
      expect(person).toMatchObject({ id: people.ada })
      return reason
    }
    await probe(
      sql`update auth_providers set audience_mode = 'allow-list' where id = ${doors.campus}`,
    )
    expect(await outcome()).toBe('audience-excluded')
    await probe(
      sql`update auth_providers set audience_mode = 'unrestricted' where id = ${doors.campus}`,
    )
    await probe(sql`update user_types set enabled = false where code = 'staff'`)
    expect(await outcome()).toBe('user-type-disabled')
    await probe(sql`update user_types set enabled = true where code = 'staff'`)
    await probe(sql`update users set enabled = false where id = ${people.ada}`)
    expect(await outcome()).toBe('user-disabled')
    await probe(sql`update users set enabled = true where id = ${people.ada}`)
  })

  it('is for whoever administers the ways in, and what it found for the session that tried', async () => {
    const nobody = await signedIn(people.lin)
    expect((await begin(doors.campus, nobody)).status).toBe(403)
    const cookie = await signedIn(people.admin)
    const back = await tryCampus(cookie)
    const landed = landing(back)
    expect((await readAt(landed, nobody)).status).toBe(403)
    // another administrator, and the same one somewhere else
    for (const elsewhere of [await signedIn(people.ada), await signedIn(people.admin)]) {
      expect((await readAt(landed, elsewhere)).status).toBe(404)
    }
    expect((await readAt(landed, cookie)).status).toBe(200)
    await probe(sql`
      update auth_flows set consumed_at = now() - interval '61 minutes'
       where id = ${landed.searchParams.get('trial')}`)
    expect((await readAt(landed, cookie)).status).toBe(404)
  })

  it('is refused where there is nothing to try, or not yet', async () => {
    const cookie = await signedIn(people.admin)
    const refusal = async (doorId: string) => {
      const response = await begin(doorId, cookie)
      return [response.status, ((await response.json()) as { _tag: string })._tag]
    }
    expect(await refusal(doors.unfinished)).toEqual([409, 'AUTH_PROVIDER_CONFIG_INCOMPLETE'])
    expect(await refusal(people.local)).toEqual([422, 'AUTH_PROVIDER_KIND_UNAVAILABLE'])
    expect(await refusal(people.admin)).toEqual([404, 'AUTH_PROVIDER_NOT_FOUND'])
  })

  it('sets out only from this application, and comes back once, to the browser that set out', async () => {
    const cookie = await signedIn(people.admin)
    const begun = await begin(doors.campus, cookie)
    const { href } = (await begun.json()) as { href: string }
    const set = `${cookie}; ${flowCookieOf(begun)}`
    const start = (headers: Record<string, string>) =>
      fetch(`${origin}${href}`, { redirect: 'manual', headers })
    for (const headers of [
      { cookie, 'sec-fetch-site': 'same-origin' },
      { cookie: set, 'sec-fetch-site': 'cross-site' },
      { cookie: set },
    ] as Record<string, string>[]) {
      expect(landing(await start(headers)).searchParams.get('error')).toBe('AUTH_FLOW_REJECTED')
    }
    // a trial of one door begins at no other
    const other = await fetch(`${origin}${href.replace('campus', 'elsewhere')}`, {
      redirect: 'manual',
      headers: { cookie: set, 'sec-fetch-site': 'same-origin' },
    })
    expect(landing(other).searchParams.get('error')).toBe('AUTH_FLOW_REJECTED')

    const refused = async (url: string, browser: string) =>
      landing(await visit(url, browser)).searchParams.get('error')
    const { away, browser } = await depart(doors.campus, cookie)
    const back = `${away.searchParams.get('service')!}&ticket=ST-1-synthetic`
    expect(await refused(back.replace('campus', 'elsewhere'), browser)).toBe(
      'AUTH_METHOD_UNAVAILABLE',
    )
    expect(landing(await visit(back, browser)).pathname).toBe('/organization/login-methods')
    // spent, the door out of service answers nobody again
    expect(await refused(back, browser)).toBe('AUTH_METHOD_UNAVAILABLE')
    const again = await depart(doors.campus, cookie)
    const forwarded = `${again.away.searchParams.get('service')!}&ticket=ST-1-synthetic`
    expect(await refused(forwarded, await signedIn(people.ada))).toBe('AUTH_FLOW_REJECTED')
  })

  it('knows an account nobody has bound from one somebody has', async () => {
    const cookie = await signedIn(people.admin)
    const through = async (answer: Record<string, string>) => {
      const { away, browser } = await depart(doors.hub, cookie)
      const back = new URL(away.searchParams.get('redirect_uri')!)
      back.search = new URLSearchParams({
        state: away.searchParams.get('state')!,
        ...answer,
      }).toString()
      return found(await visit(back.toString(), browser), cookie)
    }
    const told = [
      { name: 'id', value: '1024' },
      { name: 'login', value: 'ada-dev' },
    ]
    expect(await through({ code: 'c' })).toMatchObject({
      at: 'person',
      reason: 'binding-not-found',
      finds: 'subject',
      by: '1024',
      told,
      person: null,
    })
    await probe(sql`
      insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject)
      values (${people.tenant}, ${people.ada}, ${doors.hub}, '1024')`)
    expect(await through({ code: 'c' })).toMatchObject({
      reason: null,
      person: { displayName: 'Ada' },
    })
    // an address it does not know is the first thing to be wrong with a new one
    expect(await through({ error: 'redirect_uri_mismatch' })).toMatchObject({
      at: 'return',
      reason: 'external-rejected',
      detail: 'redirect_uri_mismatch',
    })
  })

  it('tells what an OpenID provider said of the account, and when it was not there to be asked', async () => {
    const cookie = await signedIn(people.admin)
    const { away, browser } = await depart(doors.op, cookie)
    other.nonce = away.searchParams.get('nonce')!
    const back = new URL(away.searchParams.get('redirect_uri')!)
    back.search = new URLSearchParams({
      code: 'c',
      state: away.searchParams.get('state')!,
    }).toString()
    expect(await found(await visit(back.toString(), browser), cookie)).toMatchObject({
      at: 'person',
      reason: 'binding-not-found',
      by: 'sub-ada',
      // what the token says of itself is not of the account
      told: [
        { name: 'sub', value: 'sub-ada' },
        { name: 'name', value: 'Ada' },
        { name: 'groups', value: '["staff","library"]' },
      ],
    })
    // another configuration, for its answer not to be kept from the first
    await probe(sql`update auth_providers set version = version + 1 where id = ${doors.op}`)
    other.op = 'down'
    const { response } = await depart(doors.op, cookie)
    expect(await found(response, cookie)).toMatchObject({
      at: 'departure',
      reason: 'external-unavailable',
      tookMs: null,
      told: [],
    })
  })
})
