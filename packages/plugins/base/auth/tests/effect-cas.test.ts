import { servedAt } from '@qualy/api-kit/testkit'
import { createServer as createPlainServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { NodeHttpServer } from '@effect/platform-node'
import { sql } from 'kysely'
import { Effect, Exit, Layer, Scope } from 'effect'
import { HttpRouter } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { createServer } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { requestContext } from '@qualy/api-kit/request'
import { Api } from '@qualy/api-kit/plugin'
import { AuthOutbound } from '@qualy/auth-contract/outbound'
import { loginDriversLayer, registerLoginDriver } from '@qualy/auth-contract/login'
import { sessionCookieName } from '@qualy/auth-contract/session'
import { apiHandlers as casApiHandlers, driver as casDriver } from '@qualy/plugin-auth-cas'
import { authCasApiGroup } from '@qualy/plugin-auth-cas/api'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { sessionApiGroup } from '../src/api/session.ts'
import { sessionApiHandlers } from '../src/server/http/session.ts'
import { makeOutbound } from '../src/server/outbound.ts'
import { AuthConfig } from '../src/server/auth-config.ts'
import { layer as signInLayer } from '../src/server/sign-in.ts'
import { layer as sessionLayer, viewerLayer } from '../src/server/session.ts'
import { addressedTenantLayer } from '../src/server/tenancy.ts'
import { tenantOriginLayer } from '../src/server/public-origin.ts'
import { flowCookieNameFor } from '../src/server/session-cookie.ts'
import { HARD_LIMITS } from '../src/server/limiter.ts'
import { authClosure } from './support/closure.ts'
import { authAuditLayer } from './support/audit.ts'
import { unusedEmailFlows } from './support/email-flows.ts'

// A CAS sign-in, all the way through, against a CAS server that lives in this
// file.
//
// The server here does what a real one does and nothing more: it issues a
// service ticket for the service it was sent, answers one validation of it -
// only for the exact service string it was issued to - and forgets it. Every
// person, number and attribute is made up.

const port = 3220
const origin = `http://127.0.0.1:${port}`
const base = `${origin}${QUALY_API_PREFIX}`

const api = Api.local(sessionApiGroup, authCasApiGroup)

interface Issued {
  readonly service: string
  readonly user: string
  readonly attributes: Record<string, string[]>
  /** issued on a single sign-on session the browser already had, not a fresh login */
  readonly fromSession: boolean
}

/** the CAS server: tickets it issued, what it was asked, and how it answers */
const cas = {
  server: undefined as Server | undefined,
  url: '',
  issued: new Map<string, Issued>(),
  validations: [] as { method: string; path: string; service: string | null }[],
  mode: 'normal' as 'normal' | 'down' | 'garbage',
  next: 1,
  issue(
    service: string,
    user: string,
    attributes: Record<string, string[]> = {},
    fromSession = false,
  ) {
    const ticket = `ST-${cas.next++}-synthetic`
    cas.issued.set(ticket, { service, user, attributes, fromSession })
    return ticket
  },
}

const xmlEscape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const answerXml = (form: URLSearchParams) => {
  const ticket = form.get('ticket') ?? ''
  const issued = cas.issued.get(ticket)
  // one validation per ticket, whatever came of it
  cas.issued.delete(ticket)
  if (issued === undefined) {
    return `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationFailure code="INVALID_TICKET">not recognized</cas:authenticationFailure></cas:serviceResponse>`
  }
  if (issued.service !== form.get('service')) {
    return `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationFailure code="INVALID_SERVICE">service mismatch</cas:authenticationFailure></cas:serviceResponse>`
  }
  // what renew means to a server: a ticket a standing session issued is
  // refused when the validation asks for a fresh login
  if (issued.fromSession && form.get('renew') === 'true') {
    return `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationFailure code="INVALID_TICKET">not from a new login</cas:authenticationFailure></cas:serviceResponse>`
  }
  const attributes = Object.entries(issued.attributes)
    .flatMap(([name, values]) =>
      values.map((value) => `<cas:${name}>${xmlEscape(value)}</cas:${name}>`),
    )
    .join('')
  return `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationSuccess><cas:user>${xmlEscape(issued.user)}</cas:user><cas:attributes>${attributes}</cas:attributes></cas:authenticationSuccess></cas:serviceResponse>`
}

let scope: Scope.Closeable
let db: Awaited<ReturnType<typeof createTestContext>>
let tenant: string
let userId: string

const probeInfra = () => databaseFor(db.url, { migrations: 'off', entities: authClosure })
const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

beforeAll(async () => {
  if (!postgresAvailable) return
  cas.server = createPlainServer((request, response) => {
    let body = ''
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://cas.invalid')
      const form = request.method === 'POST' ? new URLSearchParams(body) : url.searchParams
      cas.validations.push({
        method: request.method ?? '',
        path: url.pathname,
        service: form.get('service'),
      })
      if (cas.mode === 'down') {
        response.writeHead(503)
        response.end()
        return
      }
      response.writeHead(200, { 'content-type': 'application/xml; charset=utf-8' })
      response.end(cas.mode === 'garbage' ? '<cas:serviceResponse><unclosed>' : answerXml(form))
    })
  })
  await new Promise<void>((done) => cas.server!.listen(0, '127.0.0.1', done))
  cas.url = `http://127.0.0.1:${(cas.server.address() as AddressInfo).port}/cas`

  db = await createTestContext('effect-cas')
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
        registerLoginDriver(casDriver, '@qualy/plugin-auth-cas').pipe(
          Layer.provideMerge(loginDriversLayer),
        ),
      ),
    ),
  )
  // a development deployment's policy: this machine is reachable, so the CAS
  // server on loopback is; production's refusals are outbound.test's to show
  const outbound = Layer.succeed(
    AuthOutbound,
    makeOutbound({ requireHttps: false, allowLoopback: true, privateAllowlist: [] }),
  )
  const handlers = Layer.mergeAll(sessionApiHandlers, casApiHandlers).pipe(
    Layer.provide(
      Layer.mergeAll(sessionLayer, viewerLayer).pipe(
        Layer.provide(Layer.mergeAll(infra, authConfig)),
      ),
    ),
  )
  const application = HttpRouter.serve(HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)), {
    middleware: requestContext({ addresses: servedAt('law') }),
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
      const tenantId = one<{ id: string }>(
        yield* runSql(
          sql`insert into tenants (slug, name) values ('law','Law School') returning id`,
        ),
      ).id
      const orgType = one<{ id: string }>(
        yield* runSql(
          sql`insert into org_types (tenant_id, name) values (${tenantId}, 'U') returning id`,
        ),
      ).id
      const node = one<{ id: string }>(
        yield* runSql(sql`
          insert into org_nodes (tenant_id, org_type_id, name, path, depth)
          values (${tenantId}, ${orgType}, 'Root', 'r', 0) returning id`),
      ).id
      const type = one<{ id: string }>(
        yield* runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode)
          values (${tenantId}, 'student', 'Student', 'unrestricted') returning id`),
      ).id
      const user = one<{ id: string }>(
        yield* runSql(sql`
          insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email, business_no)
          values (${tenantId}, 'Test Student', ${type}, ${node}, 'student@school.edu', '20990001')
          returning id`),
      ).id
      const door = (code: string, config: Record<string, unknown>, sortOrder: number) =>
        runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, enabled, sort_order, config)
          values (${tenantId}, ${code}, 'cas', ${code}, true, ${sortOrder},
                  ${JSON.stringify(config)}::jsonb)`)
      // the standard profile, as an entrance saved before anything was derived
      yield* door('campus', { serverUrl: cas.url }, 1)
      // a server that validates at /proxyValidate, by POST, and names the
      // person in an attribute - saved with its expansion, as the form saves it
      yield* door(
        'legacy',
        {
          serverUrl: cas.url,
          protocol: 'custom',
          validateUrl: `${cas.url}/proxyValidate`,
          validateMethod: 'POST',
          identitySource: 'attribute',
          identityAttribute: 'id_number',
          derived: {
            loginUrl: `${cas.url}/login`,
            validateUrl: `${cas.url}/proxyValidate`,
            validateMethod: 'POST',
            responseFormat: 'auto',
            identity: { source: 'attribute', attribute: 'id_number', fallbackToPrincipal: false },
            renew: true,
          },
        },
        2,
      )
      // a server on a metadata address, which is never reachable
      yield* door('metadata', { serverUrl: 'http://169.254.169.254/cas' }, 3)
      return { tenantId, user }
    }).pipe(Effect.provide(probeInfra())),
  )
  tenant = seeded.tenantId
  userId = seeded.user
}, 120_000)

afterAll(async () => {
  if (!postgresAvailable) return
  await Effect.runPromise(Scope.close(scope, Exit.void))
  cas.server?.closeAllConnections()
  await new Promise<void>((done) => cas.server?.close(() => done()))
  await db.dispose()
})

beforeEach(async () => {
  if (!postgresAvailable) return
  cas.mode = 'normal'
  cas.validations.length = 0
  await Effect.runPromise(
    runSql(sql`delete from auth_rate_limit_buckets`).pipe(Effect.provide(probeInfra())),
  )
})

const visit = (url: string, cookie?: string) =>
  fetch(url, { redirect: 'manual', ...(cookie === undefined ? {} : { headers: { cookie } }) })

/** the flow cookie each departure's browser was handed, by the service it set out with */
const browsers = new Map<string, string>()

/** start at a door, and what the CAS server was told to come back to */
const depart = async (code: string, returnTo?: string) => {
  const query = returnTo === undefined ? '' : `?returnTo=${encodeURIComponent(returnTo)}`
  const response = await visit(`${base}/auth/cas/${code}/start${query}`)
  expect(response.status).toBe(302)
  const away = new URL(response.headers.get('location')!)
  const service = away.searchParams.get('service')!
  const flow = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${flowCookieNameFor(false)}=`))
    ?.split(';')[0]
  if (flow !== undefined) browsers.set(service, flow)
  return { away, service }
}

/**
 * Come back the way a CAS server sends the person back: the service, and a
 * ticket on it - in the browser that set out, unless another one is named.
 */
const comeBack = (service: string, ticket: string, browser = browsers.get(service)) =>
  visit(
    `${service}${service.includes('?') ? '&' : '?'}ticket=${encodeURIComponent(ticket)}`,
    browser,
  )

const failureOf = (response: Response) => {
  const location = new URL(response.headers.get('location') ?? '', origin)
  return { path: location.pathname, code: location.searchParams.get('error') }
}

const latestEvent = () =>
  Effect.runPromise(
    runSql<{ outcome: string; reason_code: string | null; user_id: string | null }>(
      sql`select outcome, reason_code, user_id from sign_in_events
           order by occurred_at desc, id desc limit 1`,
    ).pipe(
      Effect.map((result) => result.rows[0]!),
      Effect.provide(probeInfra()),
    ),
  )

/** the grants the person's newest session holds */
const newestGrants = () =>
  Effect.runPromise(
    runSql<{ kind: string }>(sql`
      select g.kind from session_auth_grants g
       where g.session_id = (select id from sessions where user_id = ${userId}
                              order by created_at desc, id desc limit 1)
         and g.expires_at > now()`).pipe(
      Effect.map((result) => result.rows.map((row) => row.kind)),
      Effect.provide(probeInfra()),
    ),
  )

describe.runIf(postgresAvailable)('signing in through a CAS server', () => {
  it('is offered on the sign-in page as a way out to the server', async () => {
    const response = await fetch(`${base}/auth/login-methods`)
    const body = (await response.json()) as {
      methods: { code: string; mode: string; href?: string }[]
    }
    expect(body.methods.find((method) => method.code === 'campus')).toMatchObject({
      mode: 'redirect',
      href: `${QUALY_API_PREFIX}/auth/cas/campus/start`,
    })
  })

  it('goes there with the service, and comes back signed in where it asked to', async () => {
    const { away, service } = await depart('campus', '/assessment/batches')
    expect(away.origin + away.pathname).toBe(`${cas.url}/login`)
    expect(service.startsWith(`${base}/auth/cas/campus/callback?flow=`)).toBe(true)

    const back = await comeBack(service, cas.issue(service, '20990001'))
    expect(back.status).toBe(303)
    expect(back.headers.get('location')).toBe('/assessment/batches')
    expect(back.headers.get('set-cookie')).toContain(`${sessionCookieName}=`)
    expect(back.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^qualy_session_notice=1;/),
    )
    // validated once, with the very string the flow was started with
    expect(cas.validations).toEqual([{ method: 'GET', path: '/cas/p3/serviceValidate', service }])
    const event = await latestEvent()
    expect(event).toMatchObject({ outcome: 'success', user_id: userId })
    // the server may have let them through on a session of its own
    expect(await newestGrants()).toEqual([])

    const signedIn = back.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`${sessionCookieName}=`))!
    const session = await fetch(`${base}/auth/session`, {
      headers: { cookie: signedIn.split(';')[0]! },
    })
    expect(await session.json()).toMatchObject({ user: { id: userId } })
  })

  it('signs nobody in when the way back arrives in a browser that did not set out', async () => {
    // somebody signs in at the server and forwards the address it sent back
    const { service } = await depart('campus', '/assessment/batches')
    const ticket = cas.issue(service, '20990001')
    const elsewhere = await comeBack(service, ticket, '')
    expect(failureOf(elsewhere)).toEqual({ path: '/login', code: 'AUTH_FLOW_REJECTED' })
    expect(elsewhere.headers.get('set-cookie') ?? '').not.toContain(`${sessionCookieName}=`)
    // the server was never asked, and the way back is spent for everybody
    expect(cas.validations).toEqual([])
    const late = await comeBack(service, cas.issue(service, '20990001'))
    expect(failureOf(late).code).toBe('AUTH_FLOW_REJECTED')
  })

  it('sends nobody to another site, however the way back was spelled', async () => {
    const { service } = await depart('campus', '/.//elsewhere.example/login')
    const back = await comeBack(service, cas.issue(service, '20990001'))
    expect(back.status).toBe(303)
    expect(back.headers.get('location')).toBe('/')
  })

  it('is a flow that comes back once', async () => {
    const { service } = await depart('campus')
    const ticket = cas.issue(service, '20990001')
    expect((await comeBack(service, ticket)).status).toBe(303)
    const again = await comeBack(service, cas.issue(service, '20990001'))
    expect(failureOf(again)).toEqual({ path: '/login', code: 'AUTH_FLOW_REJECTED' })
    // a flow nobody issued, and no flow at all
    const forged = await visit(`${base}/auth/cas/campus/callback?flow=nobody&ticket=ST-1-x`)
    expect(failureOf(forged).code).toBe('AUTH_FLOW_REJECTED')
    const none = await visit(`${base}/auth/cas/campus/callback?ticket=ST-1-x`)
    expect(failureOf(none).code).toBe('AUTH_FLOW_REJECTED')
    // however long the values, the person lands on the sign-in page with a reason
    const long = await visit(
      `${base}/auth/cas/campus/callback?flow=${'f'.repeat(4000)}&ticket=ST-${'t'.repeat(4000)}`,
    )
    expect(long.status).toBe(303)
    expect(failureOf(long)).toEqual({ path: '/login', code: 'AUTH_FLOW_REJECTED' })
  })

  it('is refused when the ticket was issued for another service, and the ticket is spent', async () => {
    const first = await depart('campus')
    const second = await depart('campus')
    // a ticket for the first departure, brought back on the second
    const ticket = cas.issue(first.service, '20990001')
    const crossed = await comeBack(second.service, ticket)
    expect(failureOf(crossed)).toEqual({ path: '/login', code: 'AUTH_CAS_TICKET_REJECTED' })
    // the server burned it answering, so the right return fails too
    const late = await comeBack(first.service, ticket)
    expect(failureOf(late).code).toBe('AUTH_CAS_TICKET_REJECTED')
    expect((await latestEvent()).reason_code).toBe('external-rejected')
  })

  it('takes only a service ticket, and asks the server nothing about anything else', async () => {
    for (const ticket of ['PT-1-synthetic', 'TGT-1-synthetic']) {
      const { service } = await depart('campus')
      const refused = await comeBack(service, ticket)
      expect(failureOf(refused).code).toBe('AUTH_CAS_TICKET_REJECTED')
    }
    // a return with no ticket at all: the person turned back at the server
    const { service } = await depart('campus')
    expect(failureOf(await visit(service, browsers.get(service))).code).toBe(
      'AUTH_CAS_TICKET_REJECTED',
    )
    expect(cas.validations).toEqual([])
  })

  it('finds nobody it was not told about, and creates nobody', async () => {
    const { service } = await depart('campus')
    const refused = await comeBack(service, cas.issue(service, '20990999'))
    expect(failureOf(refused).code).toBe('AUTH_PERSON_NOT_FOUND')
    const event = await latestEvent()
    expect(event).toMatchObject({
      outcome: 'failure',
      reason_code: 'user-not-found',
      user_id: null,
    })
    const people = await Effect.runPromise(
      runSql<{ count: number }>(
        sql`select count(*)::int as count from users where tenant_id = ${tenant}`,
      ).pipe(Effect.provide(probeInfra())),
    )
    expect(people.rows[0]!.count).toBe(1)
  })

  it('says the server is away, or unreadable, without saying anything else', async () => {
    cas.mode = 'down'
    const down = await depart('campus')
    expect(failureOf(await comeBack(down.service, cas.issue(down.service, '20990001'))).code).toBe(
      'AUTH_CAS_UPSTREAM_UNAVAILABLE',
    )
    expect((await latestEvent()).reason_code).toBe('external-unavailable')
    cas.mode = 'garbage'
    const garbled = await depart('campus')
    expect(
      failureOf(await comeBack(garbled.service, cas.issue(garbled.service, '20990001'))).code,
    ).toBe('AUTH_CAS_RESPONSE_INVALID')
    expect((await latestEvent()).reason_code).toBe('external-invalid')
  })

  it('never reaches a server on an address no entrance may reach', async () => {
    const { away, service } = await depart('metadata')
    expect(away.host).toBe('169.254.169.254')
    const refused = await comeBack(service, 'ST-1-synthetic')
    expect(failureOf(refused).code).toBe('AUTH_CAS_UPSTREAM_UNAVAILABLE')
  })

  it('validates where and how a custom entrance says, and reads the person from an attribute', async () => {
    const { away, service } = await depart('legacy')
    expect(away.searchParams.get('renew')).toBe('true')
    const ticket = cas.issue(service, 'demo.person', {
      id_number: ['20990001'],
      user_name: ['Test Student'],
    })
    const back = await comeBack(service, ticket)
    expect(back.status).toBe(303)
    expect(back.headers.get('location')).toBe('/')
    expect(cas.validations).toEqual([{ method: 'POST', path: '/cas/proxyValidate', service }])
    expect(await latestEvent()).toMatchObject({ outcome: 'success', user_id: userId })
    // the password was typed just now, which counts as showing it is them
    expect(await newestGrants()).toEqual(['qualy:reauthenticated'])

    // the attribute missing, and no falling back to the name
    const other = await depart('legacy')
    const missing = await comeBack(other.service, cas.issue(other.service, '20990001'))
    expect(failureOf(missing).code).toBe('AUTH_PERSON_NOT_FOUND')

    // asked for the password every time: a ticket the server issued on
    // somebody's standing session, because the browser dropped the request
    // on the way out, is not a sign-in
    const reused = await depart('legacy')
    const ticketOnSession = cas.issue(
      reused.service,
      'demo.person',
      { id_number: ['20990001'] },
      true,
    )
    const refused = await comeBack(reused.service, ticketOnSession)
    expect(failureOf(refused).code).toBe('AUTH_CAS_TICKET_REJECTED')
  })

  it('binds a fresh CAS sign-in to the initiating person and session', async () => {
    expect(failureOf(await visit(`${base}/auth/cas/legacy/start?intent=reauthenticate`)).code).toBe(
      'AUTH_REQUIRED',
    )
    await Effect.runPromise(
      runSql(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, business_no)
      select tenant_id, 'Other', user_type_id, primary_org_node_id, '20990002'
      from users where id = ${userId}`).pipe(Effect.provide(probeInfra())),
    )
    const signIn = async () => {
      const initial = await depart('legacy')
      const response = await comeBack(
        initial.service,
        cas.issue(initial.service, 'person', { id_number: ['20990001'] }),
      )
      return response.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith(`${sessionCookieName}=`))!
        .split(';')[0]!
    }
    const cookie = await signIn()
    await Effect.runPromise(
      runSql(
        sql`delete from session_auth_grants where session_id in (select id from sessions where user_id = ${userId})`,
      ).pipe(Effect.provide(probeInfra())),
    )
    expect(await newestGrants()).toEqual([])
    const sessionsBefore = await Effect.runPromise(
      runSql<{ count: number }>(
        sql`select count(*)::int as count from sessions where user_id = ${userId}`,
      ).pipe(Effect.provide(probeInfra())),
    )
    const fresh = async () => {
      const response = await visit(`${base}/auth/cas/legacy/start?intent=reauthenticate`, cookie)
      expect(response.status).toBe(302)
      const service = new URL(response.headers.get('location')!).searchParams.get('service')!
      const flow = response.headers
        .getSetCookie()
        .find((c) => c.startsWith(`${flowCookieNameFor(false)}=`))!
        .split(';')[0]!
      return { service, browser: `${cookie}; ${flow}`, flow }
    }
    const good = await fresh()
    const accepted = await comeBack(
      good.service,
      cas.issue(good.service, 'person', { id_number: ['20990001'] }),
      good.browser,
    )
    expect(accepted.headers.get('location')).toBe('/')
    expect(accepted.headers.getSetCookie().some((c) => c.startsWith(`${sessionCookieName}=`))).toBe(
      false,
    )
    expect(await newestGrants()).toEqual(['qualy:reauthenticated'])
    const sessionsAfter = await Effect.runPromise(
      runSql<{ count: number }>(
        sql`select count(*)::int as count from sessions where user_id = ${userId}`,
      ).pipe(Effect.provide(probeInfra())),
    )
    expect(sessionsAfter.rows[0]?.count).toBe(sessionsBefore.rows[0]?.count)

    const other = await fresh()
    const refused = await comeBack(
      other.service,
      cas.issue(other.service, 'person', { id_number: ['20990002'] }),
      other.browser,
    )
    expect(failureOf(refused).code).toBe('AUTH_FLOW_REJECTED')
    expect(refused.headers.getSetCookie().some((c) => c.startsWith(`${sessionCookieName}=`))).toBe(
      false,
    )

    const switched = await signIn()
    const left = await fresh()
    const changed = await comeBack(
      left.service,
      cas.issue(left.service, 'person', { id_number: ['20990001'] }),
      `${switched}; ${left.flow}`,
    )
    expect(failureOf(changed).code).toBe('AUTH_FLOW_REJECTED')
    expect(changed.headers.getSetCookie().some((c) => c.startsWith(`${sessionCookieName}=`))).toBe(
      false,
    )
  })

  it('offers nothing for a door that is not there, and slows a burst of departures', async () => {
    const nowhere = await visit(`${base}/auth/cas/nowhere/start`)
    expect(nowhere.status).toBe(303)
    expect(failureOf(nowhere)).toEqual({ path: '/login', code: 'AUTH_METHOD_UNAVAILABLE' })

    expect((await visit(`${base}/auth/cas/campus/start`)).status).toBe(302)
    // the rest of the fuse, spent the way the ones before would have spent it
    await Effect.runPromise(
      runSql(
        sql`update auth_rate_limit_buckets set attempts = ${HARD_LIMITS.flowStartByAddress.limit}
             where scope = ${HARD_LIMITS.flowStartByAddress.scope}`,
      ).pipe(Effect.provide(probeInfra())),
    )
    const slowed = await visit(`${base}/auth/cas/campus/start`)
    const location = new URL(slowed.headers.get('location')!, origin)
    expect(location.searchParams.get('error')).toBe('TOO_MANY_ATTEMPTS')
    expect(Number(location.searchParams.get('retryAfter'))).toBeGreaterThan(0)
  })
})
