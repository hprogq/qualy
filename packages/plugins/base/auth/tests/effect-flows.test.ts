import { Places } from '@qualy/auth-contract/place'
import { SignIn } from '../src/server/sign-in.ts'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { permissions as authPermissions } from '@qualy/plugin-auth/permissions'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { sql } from 'kysely'
import { Cause, ConfigProvider, Effect, Exit, Layer, Redacted } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { HttpServerRequest } from 'effect/http'
import { type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import {
  LoginSessions,
  loginDriversLayer,
  registerLoginDriver,
  type LoginDriver,
  type LoginSessionsShape,
  type ResolvedProvider,
} from '@qualy/auth-contract/login'
import { driver as localDriver } from '@qualy/plugin-auth-local'
import { userActions } from '../src/actions.ts'
import {
  AuthConfig,
  config as authConfigLayer,
  SESSION_TTL_TOO_SHORT,
} from '../src/server/auth-config.ts'
import {
  DEVELOPMENT_PUBLIC_URL,
  publicOriginFrom,
  PUBLIC_URL_INSECURE,
  PUBLIC_URL_MALFORMED,
  PUBLIC_URL_REQUIRED,
  type Addressed,
} from '@qualy/api-kit/address'
import { askedAt } from '@qualy/api-kit/testkit'
import { serviceLayer as authLayer, Iam } from '../src/server/index.ts'
import { AnonymousTenantResolver } from '../src/server/tenancy.ts'
import { safeReturnPath } from '../src/server/flows.ts'
import { HARD_LIMITS } from '../src/server/limiter.ts'
import { SYSTEM_ACCOUNT_USER_TYPE } from '../src/constants.ts'
import { authClosure } from './support/closure.ts'
import { erase } from './support/one-person.ts'
import { reauthenticated } from './support/reauthenticated.ts'
import { hashSessionToken } from '../src/session.ts'
import { SIGN_IN_DEVICE_COOKIE } from '@qualy/auth-contract/device'

// A sign-in that leaves this application and comes back.
//
// Three facts carry it: which tenant an anonymous visitor belongs to, what
// address the outside world reaches this deployment at, and the one-shot row
// that ties a departure to a return. The first two are resolvers because one
// day a host decides them; the third is the whole of what a redirect through
// somebody else's server may be trusted about.

const literal = (value: string) => ({ kind: 'literal' as const, value })

const campus: LoginDriver = {
  type: 'campus',
  presentation: { mode: 'redirect', href: ({ code }) => `/api/auth/campus/${code}/start` },
  provisioning: {
    mode: 'tenant-managed',
    entrance: { label: literal('Campus'), fields: [] },
  },
  resolution: { mode: 'binding-subject' },
  binding: { mode: 'self' },
  callback: ({ code }) => `/api/auth/campus/${code}/callback`,
  // an entrance told to ask for the password every time
  provesPresence: ({ config }) => config['renew'] === true,
  reauthenticate: ({ code }) => `/api/auth/campus/${code}/start?intent=reauthenticate`,
}
const { reauthenticate: _explicitReauthentication, ...campusWithoutReauthentication } = campus
const legacyCampus: LoginDriver = { ...campusWithoutReauthentication, type: 'legacy-campus' }

const PUBLIC_URL = 'https://qualy.example.edu'
/** and the institution everything here is asked at */
const LAW_URL = 'https://law.qualy.example.edu'

const stack = (url: string, publicUrl: string | null, at: Parameters<typeof askedAt>[0] = 'law') =>
  booted(
    authLayer.pipe(
      Layer.provideMerge(askedAt(at)),
      Layer.provideMerge(rbacLayer),
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([{ owner: 'auth', actions: userActions }]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(captchaLayer),
      Layer.provideMerge(secretsLayer),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, { entities: authClosure }),
          Layer.mergeAll(
            registerLoginDriver(localDriver),
            registerLoginDriver(campus),
            registerLoginDriver(legacyCampus),
          ).pipe(Layer.provideMerge(loginDriversLayer)),
          uiLayer,
          Layer.succeed(
            AuthConfig,
            AuthConfig.of({
              sessionTtlSeconds: 3600,
              secureCookies: false,
              sessionCookieName: 'qualy_session',
              ...(publicUrl === null ? {} : { addresses: { base: new URL(publicUrl) } }),
            }),
          ),
        ),
      ),
    ),
    { catalog: compileCatalog([{ owner: 'auth', permissions: authPermissions }]) },
  )

const run = <A, E>(
  url: string,
  effect: Effect.Effect<
    A,
    E,
    Iam | SignIn | LoginSessions | AnonymousTenantResolver | Places | Orm | Secrets
  >,
  publicUrl: string | null = PUBLIC_URL,
  at?: string | Addressed,
) => Effect.runPromiseExit(Effect.provide(effect, stack(url, publicUrl, at)))

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${Cause.pretty(exit.cause)}`)
}

const tagOf = (result: { _tag: string; failure?: unknown }) =>
  result._tag === 'Failure' ? (result.failure as { _tag?: string })._tag : undefined

const reasonOf = (result: { _tag: string; failure?: unknown }) =>
  result._tag === 'Failure' ? (result.failure as { reason?: string }).reason : undefined

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

/** a tenant with the platform door, one campus door in service, and a person */
const seed = (url: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const tenant = one<{ id: string }>(
        yield* runSql(sql`insert into tenants (slug, name) values ('law','D') returning id`),
      ).id
      const orgType = one<{ id: string }>(
        yield* runSql(
          sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
        ),
      ).id
      const root = one<{ id: string }>(
        yield* runSql(sql`
          insert into org_nodes (tenant_id, org_type_id, name, path, depth)
          values (${tenant}, ${orgType}, 'Root', 'r', 0) returning id`),
      ).id
      const system = one<{ id: string }>(
        yield* runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode, is_system)
          values (${tenant}, ${SYSTEM_ACCOUNT_USER_TYPE}, 'System', 'unrestricted', true)
          returning id`),
      ).id
      const staff = one<{ id: string }>(
        yield* runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode)
          values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`),
      ).id
      const admin = one<{ id: string }>(
        yield* runSql(sql`
          insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email)
          values (${tenant}, 'Admin', ${system}, ${root}, 'root@school.edu') returning id`),
      ).id
      const person = one<{ id: string }>(
        yield* runSql(sql`
          insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email)
          values (${tenant}, 'Ada', ${staff}, ${root}, 'ada@school.edu') returning id`),
      ).id
      const role = one<{ id: string }>(
        yield* runSql(sql`
          insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
          values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
          returning id`),
      ).id
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id) values (${tenant}, ${admin}, ${role})`)
      const local = one<{ id: string; version: number }>(
        yield* runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, is_system, sort_order)
          values (${tenant}, 'local', 'local', 'Local', true, 0) returning id, version`),
      )
      yield* runSql(sql`
        insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject, credential_hash)
        values (${tenant}, ${admin}, ${local.id}, null, 'digest')`)
      const door = one<{ id: string; version: number }>(
        yield* runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, sort_order)
          values (${tenant}, 'campus', 'campus', 'Campus', 1) returning id, version`),
      )
      const other = one<{ id: string; version: number }>(
        yield* runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, sort_order)
          values (${tenant}, 'campus-two', 'campus', 'Campus two', 2) returning id, version`),
      )
      const session = one<{ id: string }>(
        yield* runSql(sql`
          insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
          values (${tenant}, ${person}, ${local.id}, ${hashSessionToken(PERSON_TOKEN)},
                  now() + interval '1 day')
          returning id`),
      ).id
      // it showed it is theirs a moment ago, which a bind begins from
      yield* reauthenticated(session)
      const as: Principal = { tenantId: tenant, userId: admin, sessionId: 's' }
      return { tenant, admin, person, local, door, other, session, as }
    }).pipe(Effect.provide(databaseFor(url, { migrations: 'off', entities: authClosure }))),
  )

/** the seeded person's session token, as their browser carries it */
const PERSON_TOKEN = 'person-session-token'

/** the request a browser sends, carrying these cookies */
const inBrowser = (cookies: Readonly<Record<string, string>>) =>
  Effect.provideService(
    HttpServerRequest.HttpServerRequest,
    HttpServerRequest.fromWeb(
      new Request('http://localhost/', {
        headers: {
          cookie: Object.entries(cookies)
            .map(([name, value]) => `${name}=${value}`)
            .join('; '),
        },
      }),
    ),
  )

/** sets out on a redirect, as a driver's start route does */
const setOut = (input: Parameters<LoginSessionsShape['startFlow']>[0]) =>
  Effect.flatMap(LoginSessions, (sessions) => sessions.startFlow(input)).pipe(inBrowser({}))

/**
 * Comes back the way a callback does, in the browser that set out: it
 * carries the state it was handed and the seeded person's session.
 */
const comeBack = (
  input: { provider: ResolvedProvider; state: string },
  cookies: Readonly<Record<string, string>> = {
    qualy_flow: input.state,
    qualy_session: PERSON_TOKEN,
  },
) =>
  Effect.flatMap(LoginSessions, (sessions) => sessions.consumeFlow(input)).pipe(inBrowser(cookies))

/** the entrance as a driver receives it, for a code the seed created */
const resolve = (code: string) =>
  Effect.flatMap(LoginSessions, (sessions) =>
    sessions.resolveProvider({ providerCode: code, expectedType: 'campus' }),
  ).pipe(Effect.map((found) => found!))

describe('the address this deployment is reached at', () => {
  it('is an origin and nothing else', () => {
    expect(publicOriginFrom('https://qualy.example.edu')).toBe('https://qualy.example.edu')
    expect(publicOriginFrom(' https://qualy.example.edu/ ')).toBe('https://qualy.example.edu')
    expect(publicOriginFrom('https://qualy.example.edu:8443')).toBe(
      'https://qualy.example.edu:8443',
    )
    // everything that would move, or carry, what is appended to it
    for (const wrong of [
      'qualy.example.edu',
      'https://qualy.example.edu/qualy',
      'https://qualy.example.edu/?x=1',
      'https://qualy.example.edu/#a',
      'https://user:pw@qualy.example.edu',
      'ftp://qualy.example.edu',
      '',
    ]) {
      expect(publicOriginFrom(wrong), wrong).toBeUndefined()
    }
  })

  const configured = (env: Record<string, string>) =>
    Effect.runPromiseExit(
      Effect.flatMap(AuthConfig, (settings) =>
        Effect.succeed(settings.addresses?.base.origin),
      ).pipe(
        Effect.provide(
          authConfigLayer({}, { manifestDir: '/somewhere' }).pipe(
            Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          ),
        ),
      ),
    )

  it('is the vite server in development, said out loud in production, and never wrong', async () => {
    expect(ok(await configured({}))).toBe(DEVELOPMENT_PUBLIC_URL)
    // production does not start without one, empty or absent
    const unsets: Record<string, string>[] = [
      {},
      { QUALY_PUBLIC_URL: '' },
      { QUALY_PUBLIC_URL: '  ' },
    ]
    for (const unset of unsets) {
      const refused = await configured({ NODE_ENV: 'production', ...unset })
      expect(Exit.isFailure(refused)).toBe(true)
      expect(Cause.pretty((refused as Exit.Failure<unknown, unknown>).cause)).toContain(
        PUBLIC_URL_REQUIRED,
      )
    }
    expect(ok(await configured({ NODE_ENV: 'production', QUALY_PUBLIC_URL: PUBLIC_URL }))).toBe(
      PUBLIC_URL,
    )
    const malformed = await configured({ QUALY_PUBLIC_URL: 'qualy.example.edu' })
    expect(Cause.pretty((malformed as Exit.Failure<unknown, unknown>).cause)).toContain(
      PUBLIC_URL_MALFORMED,
    )
    const insecure = await configured({
      NODE_ENV: 'production',
      QUALY_PUBLIC_URL: 'http://qualy.example.edu',
    })
    expect(Cause.pretty((insecure as Exit.Failure<unknown, unknown>).cause)).toContain(
      PUBLIC_URL_INSECURE,
    )
  })
})

describe('how long a session lasts', () => {
  const lifetime = (env: Record<string, string>) =>
    Effect.runPromiseExit(
      Effect.flatMap(AuthConfig, (settings) => Effect.succeed(settings.sessionTtlSeconds)).pipe(
        Effect.provide(
          authConfigLayer({}, { manifestDir: '/somewhere' }).pipe(
            Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          ),
        ),
      ),
    )

  it('is a week unless a deployment says otherwise, in whole seconds of at least ten minutes', async () => {
    expect(ok(await lifetime({}))).toBe(604_800)
    expect(ok(await lifetime({ QUALY_SESSION_TTL_SECONDS: '86400' }))).toBe(86_400)
    for (const wrong of ['1.5', 'a-week']) {
      const exit = await lifetime({ QUALY_SESSION_TTL_SECONDS: wrong })
      expect(Cause.pretty((exit as Exit.Failure<unknown, unknown>).cause), wrong).toContain(
        'QUALY_SESSION_TTL_SECONDS',
      )
    }
    for (const short of ['-1', '0', '599']) {
      const exit = await lifetime({ QUALY_SESSION_TTL_SECONDS: short })
      expect(Cause.pretty((exit as Exit.Failure<unknown, unknown>).cause), short).toContain(
        SESSION_TTL_TOO_SHORT,
      )
    }
  })
})

describe('where somebody asked to be returned to', () => {
  it('is a path inside this application, or nothing', () => {
    expect(safeReturnPath('/assessment/batches?open=1')).toBe('/assessment/batches?open=1')
    // a deep link with its query survives the round trip whole
    const deep = `/assessment/batches?${'q=1&'.repeat(200)}`
    expect(safeReturnPath(deep)).toBe(deep)
    for (const wrong of [
      undefined,
      'https://elsewhere.example/',
      '//elsewhere.example/',
      'javascript:alert(1)',
      '/\\elsewhere.example/',
      `/${'x'.repeat(2048)}`,
    ]) {
      expect(safeReturnPath(wrong), String(wrong)).toBeUndefined()
    }
  })
})

describe.runIf(postgresAvailable)('where an anonymous visitor is', () => {
  it('is what the address says, and nowhere when nobody can sign in there', async () => {
    const db = await createTestContext('flows-tenancy')
    const write = (statement: ReturnType<typeof sql>) =>
      Effect.runPromise(
        runSql(statement).pipe(
          Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure })),
        ),
      )
    /** where an address leads, and whose ways in are offered there */
    const at = async (asked: string | Addressed) => {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const place = yield* (yield* Places).here
          const tenant = yield* Effect.result((yield* AnonymousTenantResolver).resolve)
          return [place, tenant._tag === 'Success' ? tenant.success.slug : tagOf(tenant)]
        }),
        PUBLIC_URL,
        asked,
      )
      return ok(exit)
    }
    const nowhere = [{ kind: 'nowhere', entrance: PUBLIC_URL }, 'TenantUnavailable']
    try {
      const f = await seed(db.url)
      await write(sql`insert into tenants (slug, name) values ('arts', 'A')`)
      expect(await at('law')).toEqual([
        { kind: 'institution', id: f.tenant, slug: 'law', name: 'D' },
        'law',
      ])
      expect((await at('arts'))[1]).toBe('arts')
      expect(await at({ kind: 'entrance' })).toEqual([{ kind: 'entrance' }, 'TenantUnavailable'])
      expect(await at({ kind: 'nowhere' })).toEqual(nowhere)
      // never there, switched off and lapsed are one answer
      expect(await at('medicine')).toEqual(nowhere)
      await write(sql`update tenants set enabled = false where slug = 'law'`)
      expect(await at('law')).toEqual(nowhere)
      await write(
        sql`update tenants set expires_at = now() - interval '1 second' where slug = 'arts'`,
      )
      expect(await at('arts')).toEqual(nowhere)
    } finally {
      await db.dispose()
    }
  })

  it('is asked of the ones that are open and listed, by name and address', async () => {
    const db = await createTestContext('flows-institutions')
    try {
      const listed = await run(
        db.url,
        Effect.gen(function* () {
          yield* runSql(sql`
            insert into tenants (slug, name, enabled, listed, expires_at) values
              ('law', '法学院', true, true, null),
              ('arts', '艺术学院', true, true, now() + interval '1 day'),
              ('math-10', '数学 10 系', true, true, null),
              ('math-9', '数学 9 系', true, true, null),
              ('closed', '已停用', false, true, null),
              ('quiet', '不列出', true, false, null),
              ('lapsed', '已到期', true, true, now() - interval '1 day')`)
          const signIn = yield* SignIn
          return {
            zh: yield* signIn.institutions('zh-CN'),
            en: (yield* signIn.institutions('en-US')).length,
          }
        }),
        PUBLIC_URL,
        { kind: 'entrance' },
      )
      const { zh, en } = ok(listed)
      expect(zh).toEqual([
        { name: '法学院', address: 'https://law.qualy.example.edu' },
        { name: '数学 9 系', address: 'https://math-9.qualy.example.edu' },
        { name: '数学 10 系', address: 'https://math-10.qualy.example.edu' },
        { name: '艺术学院', address: 'https://arts.qualy.example.edu' },
      ])
      expect(en).toBe(4)
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('an entrance that sends people away', () => {
  it('is not ready, and cannot be put in service, until this deployment has an address', async () => {
    const db = await createTestContext('flows-origin')
    try {
      const f = await seed(db.url)
      const without = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const iam = yield* Iam
            const detail = yield* iam.providers.detail(f.tenant, f.door.id)
            const refused = yield* Effect.result(
              iam.providers.setStatus(f.tenant, f.door.id, 'active', f.door.version, f.as),
            )
            const resolved = yield* resolve('campus')
            return { detail, refused, resolved }
          }),
          null,
        ),
      )
      expect(without.detail.provider.setup).toBe('incomplete')
      expect(without.detail.missing).toEqual([{ kind: 'public-origin' }])
      expect(without.detail.callbackUrl).toBeNull()
      expect(tagOf(without.refused)).toBe('AUTH_PROVIDER_CONFIG_INCOMPLETE')
      expect(without.resolved).toBeUndefined()

      const with_ = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const iam = yield* Iam
            const detail = yield* iam.providers.detail(f.tenant, f.door.id)
            const version = yield* iam.providers.setStatus(
              f.tenant,
              f.door.id,
              'active',
              f.door.version,
              f.as,
            )
            const sessions = yield* LoginSessions
            const provider = yield* resolve('campus')
            const callback = yield* sessions.callbackUrl(provider)
            return { detail, version, callback: callback.toString() }
          }),
        ),
      )
      expect(with_.detail.provider.setup).toBe('complete')
      expect(with_.detail.callbackUrl).toBe(`${LAW_URL}/api/auth/campus/campus/callback`)
      expect(with_.callback).toBe(`${LAW_URL}/api/auth/campus/campus/callback`)
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('one redirect through somebody else’s server', () => {
  it('is taken up once, by the entrance that started it, and never again', async () => {
    const db = await createTestContext('flows-consume')
    try {
      await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const door = yield* resolve('campus')
            const other = yield* resolve('campus-two')
            const started = yield* setOut({
              provider: door,
              purpose: 'login',
              returnPath: '/assessment/batches',
              payload: Redacted.make('{"verifier":"v"}'),
            })
            const state = Redacted.value(started.state)
            const stored = yield* runSql<{ state_hash: string; payload_sealed: string }>(
              sql`select state_hash, payload_sealed from auth_flows where id = ${started.flowId}`,
            )
            // the wrong entrance burns it without taking it up
            const strayed = yield* Effect.result(comeBack({ provider: other, state }))
            const afterStray = yield* Effect.result(comeBack({ provider: door, state }))

            const again = yield* setOut({
              provider: door,
              purpose: 'login',
              returnPath: 'https://elsewhere.example/',
              payload: Redacted.make('{"verifier":"w"}'),
            })
            const taken = yield* comeBack({
              provider: door,
              state: Redacted.value(again.state),
            })
            // a path that only names another host once its dot segments fold
            const folded = yield* setOut({
              provider: door,
              purpose: 'login',
              returnPath: '/.//elsewhere.example/',
            })
            const foldedTaken = yield* comeBack({
              provider: door,
              state: Redacted.value(folded.state),
            })
            // and one stored before that was judged, judged on the way out
            const older = yield* setOut({ provider: door, purpose: 'login' })
            yield* runSql(
              sql`update auth_flows set return_path = '/.//elsewhere.example/' where id = ${older.flowId}`,
            )
            const storedTaken = yield* comeBack({
              provider: door,
              state: Redacted.value(older.state),
            })
            const replayed = yield* Effect.result(
              comeBack({ provider: door, state: Redacted.value(again.state) }),
            )
            const unknown = yield* Effect.result(
              comeBack({ provider: door, state: 'nobody-issued-this' }),
            )

            const stale = yield* setOut({ provider: door, purpose: 'login' })
            yield* runSql(
              sql`update auth_flows set expires_at = now() - interval '1 minute' where id = ${stale.flowId}`,
            )
            const expired = yield* Effect.result(
              comeBack({ provider: door, state: Redacted.value(stale.state) }),
            )
            return {
              started,
              stored: stored.rows[0]!,
              strayed,
              afterStray,
              taken,
              foldedTaken,
              storedTaken,
              replayed,
              unknown,
              expired,
            }
          }),
        ),
      )
      // the state is a secret, and the payload is not readable in the row
      expect(answer.stored.state_hash).not.toBe(Redacted.value(answer.started.state))
      expect(answer.stored.state_hash).toMatch(/^[0-9a-f]{64}$/)
      expect(answer.stored.payload_sealed).not.toContain('verifier')

      expect(reasonOf(answer.strayed)).toBe('provider-mismatch')
      // and it was spent doing so
      expect(reasonOf(answer.afterStray)).toBe('consumed')

      expect(answer.taken.purpose).toBe('login')
      expect(Redacted.value(answer.taken.payload!)).toBe('{"verifier":"w"}')
      // a return path that leaves the application is dropped at the start
      expect(answer.taken.returnPath).toBeUndefined()
      expect(answer.foldedTaken.returnPath).toBeUndefined()
      expect(answer.storedTaken.returnPath).toBeUndefined()
      expect(reasonOf(answer.replayed)).toBe('consumed')
      expect(reasonOf(answer.unknown)).toBe('unknown')
      expect(reasonOf(answer.expired)).toBe('expired')
    } finally {
      await db.dispose()
    }
  })

  it('binds an account for the person who began it, in the session they began it in', async () => {
    const db = await createTestContext('flows-bind')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const door = yield* resolve('campus')
            const nowhere = yield* Effect.result(
              setOut({
                provider: door,
                purpose: 'bind',
                // a session nobody has: a bind may only be pinned to a live one
                binding: { userId: f.person, sessionId: '99999999-9999-4999-8999-999999999999' },
              }),
            )
            const started = yield* setOut({
              provider: door,
              purpose: 'bind',
              binding: { userId: f.person, sessionId: f.session },
            })
            const taken = yield* comeBack({
              provider: door,
              state: Redacted.value(started.state),
            })

            // a bind whose session ended on the way is not a bind
            const second = yield* setOut({
              provider: door,
              purpose: 'bind',
              binding: { userId: f.person, sessionId: f.session },
            })
            yield* runSql(sql`delete from sessions where id = ${f.session}`)
            const orphaned = yield* Effect.result(
              comeBack({ provider: door, state: Redacted.value(second.state) }),
            )
            const left = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from auth_flows where session_id = ${f.session}`,
            )
            return { nowhere, taken, orphaned, left: left.rows[0]!.count }
          }),
        ),
      )
      expect(reasonOf(answer.nowhere)).toBe('session-mismatch')
      expect(answer.taken).toMatchObject({ purpose: 'bind', userId: expect.any(String) })
      // the session went, and so did the flows that belonged to it
      expect(reasonOf(answer.orphaned)).toBe('unknown')
      expect(answer.left).toBe(0)
    } finally {
      await db.dispose()
    }
  })

  it('is taken up only in the browser that set out, and a bind only in its session', async () => {
    const db = await createTestContext('flows-browser')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const door = yield* resolve('campus')
            // somebody set out and forwarded the way back to another browser
            const forwarded = yield* setOut({ provider: door, purpose: 'login' })
            const elsewhere = yield* Effect.result(
              comeBack({ provider: door, state: Redacted.value(forwarded.state) }, {}),
            )
            // and it was spent there, so the browser that set out has lost it
            const afterwards = yield* Effect.result(
              comeBack({ provider: door, state: Redacted.value(forwarded.state) }),
            )
            // a browser that set out on a way of its own is not the one either
            const mine = yield* setOut({ provider: door, purpose: 'login' })
            const theirs = yield* setOut({ provider: door, purpose: 'login' })
            const crossed = yield* Effect.result(
              comeBack(
                { provider: door, state: Redacted.value(theirs.state) },
                { qualy_flow: Redacted.value(mine.state) },
              ),
            )
            // a bind back in the browser that set out, signed out by then, or
            // signed in as somebody else
            const bind = () =>
              setOut({
                provider: door,
                purpose: 'bind',
                binding: { userId: f.person, sessionId: f.session },
              })
            const signedOut = yield* bind()
            const unsigned = yield* Effect.result(
              comeBack(
                { provider: door, state: Redacted.value(signedOut.state) },
                { qualy_flow: Redacted.value(signedOut.state) },
              ),
            )
            const switched = yield* bind()
            const otherSession = yield* Effect.result(
              comeBack(
                { provider: door, state: Redacted.value(switched.state) },
                { qualy_flow: Redacted.value(switched.state), qualy_session: 'somebody-else' },
              ),
            )
            return { elsewhere, afterwards, crossed, unsigned, otherSession }
          }),
        ),
      )
      expect(reasonOf(answer.elsewhere)).toBe('browser-mismatch')
      expect(reasonOf(answer.afterwards)).toBe('consumed')
      expect(reasonOf(answer.crossed)).toBe('browser-mismatch')
      expect(reasonOf(answer.unsigned)).toBe('session-mismatch')
      expect(reasonOf(answer.otherSession)).toBe('session-mismatch')
    } finally {
      await db.dispose()
    }
  })

  it('ends when the entrance or the person it belongs to does', async () => {
    const db = await createTestContext('flows-ended')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const iam = yield* Iam
            const door = yield* resolve('campus')
            const other = yield* resolve('campus-two')
            const ofDoor = yield* setOut({ provider: door, purpose: 'login' })
            const ofPerson = yield* setOut({
              provider: other,
              purpose: 'bind',
              binding: { userId: f.person, sessionId: f.session },
            })
            yield* iam.providers.remove(f.tenant, f.door.id, f.door.version, f.as)
            const doorGone = yield* Effect.result(
              comeBack({ provider: door, state: Redacted.value(ofDoor.state) }),
            )
            yield* erase(f.tenant, f.person, f.as)
            const personGone = yield* Effect.result(
              comeBack({ provider: other, state: Redacted.value(ofPerson.state) }),
            )
            const rows = yield* runSql<{ id: string; consumed: boolean }>(
              sql`select id, consumed_at is not null as consumed from auth_flows`,
            )
            return { doorGone, personGone, rows: rows.rows }
          }),
        ),
      )
      // a door is only soft-deleted, so its open flows are burned by name
      expect(reasonOf(answer.doorGone)).toBe('consumed')
      // a person's flows are pinned to a session, and sessions are deleted
      // with the person: the row is gone rather than spent
      expect(reasonOf(answer.personGone)).toBe('unknown')
      expect(answer.rows.filter((row) => !row.consumed)).toEqual([])
    } finally {
      await db.dispose()
    }
  })

  it('will not open a payload that was moved onto another flow', async () => {
    const db = await createTestContext('flows-payload')
    try {
      await seed(db.url)
      const moved = await run(
        db.url,
        Effect.gen(function* () {
          const door = yield* resolve('campus')
          const first = yield* setOut({
            provider: door,
            purpose: 'login',
            payload: Redacted.make('{"verifier":"v"}'),
          })
          const second = yield* setOut({ provider: door, purpose: 'login' })
          yield* runSql(sql`
            update auth_flows set payload_sealed =
              (select payload_sealed from auth_flows where id = ${first.flowId})
             where id = ${second.flowId}`)
          return yield* comeBack({
            provider: door,
            state: Redacted.value(second.state),
          })
        }),
      )
      // a defect rather than a refusal: nothing a sign-in can answer
      expect(Exit.isFailure(moved)).toBe(true)
      expect(Cause.pretty((moved as Exit.Failure<unknown, unknown>).cause)).toContain(
        'SecretUnreadable',
      )
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('what a driver keeps through a redirect', () => {
  it('is made from the state it is issued under, and sealed before it is stored', async () => {
    const db = await createTestContext('flows-factory')
    try {
      await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const door = yield* resolve('campus')
            let seen: string | undefined
            const started = yield* setOut({
              provider: door,
              purpose: 'login',
              // the address a CAS server is told to come back to carries the
              // state itself, so it can only be written once the state exists
              payload: (state) => {
                seen = Redacted.value(state)
                return Redacted.make(`https://qualy.example.edu/cb?flow=${seen}`)
              },
            })
            const stored = yield* runSql<{ payload_sealed: string }>(
              sql`select payload_sealed from auth_flows where id = ${started.flowId}`,
            )
            const taken = yield* comeBack({
              provider: door,
              state: Redacted.value(started.state),
            })
            return { started, seen, stored: stored.rows[0]!, taken }
          }),
        ),
      )
      const state = Redacted.value(answer.started.state)
      expect(answer.seen).toBe(state)
      expect(answer.stored.payload_sealed).not.toContain(state)
      expect(Redacted.value(answer.taken.payload!)).toBe(
        `https://qualy.example.edu/cb?flow=${state}`,
      )
    } finally {
      await db.dispose()
    }
  })

  it('is started only so often from one place', async () => {
    const { limit } = HARD_LIMITS.flowStartByAddress
    const db = await createTestContext('flows-throttle')
    try {
      await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const door = yield* resolve('campus')
            const outcomes: (string | undefined)[] = []
            for (let started = 0; started <= limit; started += 1) {
              outcomes.push(
                tagOf(yield* Effect.result(setOut({ provider: door, purpose: 'login' }))),
              )
            }
            const rows = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from auth_flows`,
            )
            return { outcomes, rows: rows.rows[0]!.count }
          }),
        ),
      )
      expect(answer.outcomes.slice(0, limit)).toEqual(
        Array.from({ length: limit }, () => undefined),
      )
      expect(answer.outcomes[limit]).toBe('TOO_MANY_ATTEMPTS')
      // the one refused cost no row
      expect(answer.rows).toBe(limit)
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('an account bound from the other side', () => {
  const serving = (url: string, id: string) =>
    Effect.runPromise(
      runSql(sql`update auth_providers set enabled = true where id = ${id}`).pipe(
        Effect.provide(databaseFor(url, { migrations: 'off', entities: authClosure })),
      ),
    )

  /** a bind flow for the seeded person, taken up the way a callback takes it */
  const bindFlow = (door: ResolvedProvider, userId: string, sessionId: string) =>
    Effect.gen(function* () {
      const started = yield* setOut({
        provider: door,
        purpose: 'bind',
        binding: { userId, sessionId },
      })
      return yield* comeBack({ provider: door, state: Redacted.value(started.state) })
    })

  it('binds the person the flow began with, once, and never a subject somebody holds', async () => {
    const db = await createTestContext('flows-bind-subject')
    try {
      const f = await seed(db.url)
      await serving(db.url, f.door.id)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const door = yield* resolve('campus')
            const login = yield* setOut({ provider: door, purpose: 'login' })
            const loginTaken = yield* comeBack({
              provider: door,
              state: Redacted.value(login.state),
            })
            // a sign-in is not a bind, whatever the callback carried
            const notBind = yield* Effect.result(
              sessions.bindSubject({ provider: door, flow: loginTaken, subject: '12345' }),
            )
            // a flow that was never taken up is not one either
            const forged = yield* Effect.result(
              sessions.bindSubject({
                provider: door,
                flow: {
                  flowId: '99999999-9999-4999-8999-999999999999',
                  purpose: 'bind',
                  userId: f.person,
                  sessionId: f.session,
                },
                subject: '12345',
              }),
            )
            const bound = yield* sessions.bindSubject({
              provider: door,
              flow: yield* bindFlow(door, f.person, f.session),
              subject: '12345',
              displayLabel: 'ada-lovelace',
            })
            const again = yield* Effect.result(
              sessions.bindSubject({
                provider: door,
                flow: yield* bindFlow(door, f.person, f.session),
                subject: '67890',
              }),
            )
            const found = yield* sessions.findBindingBySubject({
              tenantId: f.tenant,
              providerId: f.door.id,
              subject: '12345',
            })
            const audited = yield* runSql<{ action: string }>(
              sql`select action_code as action from audit_events where target_id = ${f.person}`,
            )
            return { notBind, forged, bound, again, found, audited: audited.rows }
          }),
        ),
      )
      expect(reasonOf(answer.notBind)).toBe('not-a-bind')
      expect(reasonOf(answer.forged)).toBe('not-a-bind')
      expect(answer.found).toMatchObject({ id: answer.bound.bindingId, userId: expect.any(String) })
      expect(reasonOf(answer.again)).toBe('already-bound')
      expect(answer.audited.map((row) => row.action)).toContain('auth.binding.write')
    } finally {
      await db.dispose()
    }
  })

  it('refuses a subject held by somebody else, and a door that stopped serving', async () => {
    const db = await createTestContext('flows-bind-refused')
    try {
      const f = await seed(db.url)
      await serving(db.url, f.door.id)
      await Effect.runPromise(
        runSql(sql`
          insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject)
          values (${f.tenant}, ${f.admin}, ${f.door.id}, 'taken')`).pipe(
          Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure })),
        ),
      )
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const door = yield* resolve('campus')
            const taken = yield* Effect.result(
              sessions.bindSubject({
                provider: door,
                flow: yield* bindFlow(door, f.person, f.session),
                subject: 'taken',
              }),
            )
            const flow = yield* bindFlow(door, f.person, f.session)
            yield* runSql(sql`update auth_providers set enabled = false where id = ${f.door.id}`)
            const closed = yield* Effect.result(
              sessions.bindSubject({ provider: door, flow, subject: 'fresh' }),
            )
            return { taken, closed }
          }),
        ),
      )
      expect(reasonOf(answer.taken)).toBe('subject-taken')
      expect(reasonOf(answer.closed)).toBe('provider-unavailable')
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('what a session keeps from the other side', () => {
  it('refreshes a provider grant on the initiating session during reauthentication', async () => {
    const db = await createTestContext('flows-reauth-grant')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const secrets = yield* Secrets
            for (const value of ['first', 'second']) {
              yield* sessions
                .completeLogin({
                  tenantId: f.tenant,
                  providerId: f.door.id,
                  userId: f.person,
                  reauthenticationSessionId: f.session,
                  grants: [{ kind: 'upstream-session', state: Redacted.make(value) }],
                })
                .pipe(inBrowser({ qualy_session: PERSON_TOKEN }))
            }
            const rows = yield* runSql<{ session_id: string; state_sealed: string }>(sql`
          select session_id, state_sealed from session_auth_grants where kind = 'upstream-session'`)
            const opened = yield* secrets.open(
              {
                tenantId: f.tenant,
                ownerKind: 'session-grant',
                ownerId: f.session,
                key: `${f.door.id}:upstream-session:v1`,
              },
              rows.rows[0]!.state_sealed,
            )
            return { rows: rows.rows, opened }
          }),
        ),
      )
      expect(answer.rows).toHaveLength(1)
      expect(answer.rows[0]?.session_id).toBe(f.session)
      expect(Redacted.value(answer.opened)).toBe('second')
    } finally {
      await db.dispose()
    }
  })

  it('is written with the session, sealed under it, and goes with it', async () => {
    const db = await createTestContext('flows-grants')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const secrets = yield* Secrets
            yield* sessions.completeLogin({
              tenantId: f.tenant,
              providerId: f.door.id,
              userId: f.person,
              grants: [{ kind: 'upstream-session', state: Redacted.make('TGT-upstream-value') }],
            })
            const rows = yield* runSql<{
              session_id: string
              auth_provider_id: string
              kind: string
              state_sealed: string
            }>(
              sql`select session_id, auth_provider_id, kind, state_sealed from session_auth_grants
                   where kind = 'upstream-session'`,
            )
            const grant = rows.rows[0]!
            const opened = yield* secrets.open(
              {
                tenantId: f.tenant,
                ownerKind: 'session-grant',
                ownerId: grant.session_id,
                key: `${f.door.id}:upstream-session:v1`,
              },
              grant.state_sealed,
            )
            // lifted onto another session, it does not open
            const lifted = yield* Effect.result(
              secrets.open(
                {
                  tenantId: f.tenant,
                  ownerKind: 'session-grant',
                  ownerId: f.session,
                  key: `${f.door.id}:upstream-session:v1`,
                },
                grant.state_sealed,
              ),
            )
            yield* runSql(sql`delete from sessions where id = ${grant.session_id}`)
            const left = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from session_auth_grants
                   where session_id = ${grant.session_id}`,
            )
            return { rows: rows.rows, opened, lifted, left: left.rows[0]!.count }
          }).pipe(
            Effect.provideService(
              HttpServerRequest.HttpServerRequest,
              HttpServerRequest.fromWeb(
                new Request('http://localhost/api/auth/campus/campus/callback'),
              ),
            ),
          ),
        ),
      )
      expect(answer.rows).toHaveLength(1)
      expect(answer.rows[0]).toMatchObject({
        auth_provider_id: expect.any(String),
        kind: 'upstream-session',
      })
      expect(answer.rows[0]!.state_sealed).not.toContain('TGT-upstream-value')
      expect(Redacted.value(answer.opened)).toBe('TGT-upstream-value')
      expect(tagOf(answer.lifted)).toBe('SecretUnreadable')
      expect(answer.left).toBe(0)
    } finally {
      await db.dispose()
    }
  })
})

/** a session of the seeded person's, opened now and never shown to be theirs since */
const openedFor = (f: { tenant: string; person: string; local: { id: string } }) =>
  Effect.map(
    runSql<{ id: string }>(sql`
      insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
      values (${f.tenant}, ${f.person}, ${f.local.id}, md5(random()::text) || md5(random()::text),
              now() + interval '1 day')
      returning id`),
    (result) => result.rows[0]!.id,
  )

/** the kinds of grant the person's newest session holds */
const newestGrants = (person: string) =>
  Effect.map(
    runSql<{ kind: string }>(sql`
      select g.kind from session_auth_grants g
       where g.session_id = (select id from sessions where user_id = ${person}
                              order by created_at desc, id desc limit 1)
         and g.expires_at > now()`),
    (result) => result.rows.map((row) => row.kind),
  )

const signingIn = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.provideService(
      HttpServerRequest.HttpServerRequest,
      HttpServerRequest.fromWeb(new Request('http://localhost/api/auth/campus/campus/callback')),
    ),
  )

describe.runIf(postgresAvailable)('showing it is you again', () => {
  it('is what a bind begins from, a moment before', async () => {
    const db = await createTestContext('flows-bind-reauthenticated')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const door = yield* resolve('campus')
            const fresh = yield* openedFor(f)
            const stale = yield* openedFor(f)
            yield* reauthenticated(stale, -1)
            const bind = (sessionId: string) =>
              setOut({ provider: door, purpose: 'bind', binding: { userId: f.person, sessionId } })
            const refusedFresh = tagOf(yield* Effect.result(bind(fresh)))
            const refusedStale = tagOf(yield* Effect.result(bind(stale)))
            const started = yield* bind(f.session)
            const flows = yield* runSql<{ session_id: string }>(
              sql`select session_id from auth_flows where purpose = 'bind'`,
            )
            return {
              refusedFresh,
              refusedStale,
              started: started.flowId.length > 0,
              flows: flows.rows.map((row) => row.session_id),
            }
          }),
        ),
      )
      expect(answer).toEqual({
        refusedFresh: 'AUTH_REAUTHENTICATION_REQUIRED',
        refusedStale: 'AUTH_REAUTHENTICATION_REQUIRED',
        started: true,
        flows: [answer.flows[0]],
      })
    } finally {
      await db.dispose()
    }
  })

  it('is a sign-in the driver saw ask for the credentials just now, on its word alone', async () => {
    const db = await createTestContext('flows-sign-in-reauthenticates')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const signIn = (providerId: string, present?: boolean) =>
              signingIn(
                sessions.completeLogin({
                  tenantId: f.tenant,
                  providerId,
                  userId: f.person,
                  ...(present === undefined ? {} : { present }),
                }),
              )
            yield* signIn(f.local.id, true)
            const password = yield* newestGrants(f.person)
            yield* signIn(f.door.id)
            const riding = yield* newestGrants(f.person)
            // the entrance is now told to ask for the password every time;
            // a sign-in its driver checked before that says nothing more
            yield* runSql(
              sql`update auth_providers set config = '{"renew": true}' where id = ${f.door.id}`,
            )
            yield* signIn(f.door.id)
            const settingsMoved = yield* newestGrants(f.person)
            yield* signIn(f.door.id, true)
            const asking = yield* newestGrants(f.person)
            return { password, riding, settingsMoved, asking }
          }),
        ),
      )
      expect(answer).toEqual({
        password: ['qualy:reauthenticated'],
        riding: [],
        settingsMoved: [],
        asking: ['qualy:reauthenticated'],
      })
    } finally {
      await db.dispose()
    }
  })

  it('is never a grant a driver hands in under the core’s own name', async () => {
    const db = await createTestContext('flows-grant-reserved')
    try {
      const f = await seed(db.url)
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const sessions = yield* LoginSessions
          yield* signingIn(
            sessions.completeLogin({
              tenantId: f.tenant,
              providerId: f.door.id,
              userId: f.person,
              grants: [{ kind: 'qualy:reauthenticated', state: Redacted.make('forged') }],
            }),
          )
        }),
      )
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
    } finally {
      await db.dispose()
    }
  })

  it('is asked in the way the account has: its password, its proven address, or a way in', async () => {
    const db = await createTestContext('flows-reauthentication-method')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const iam = yield* Iam
            const own: Principal = { tenantId: f.tenant, userId: f.person, sessionId: f.session }
            const asked = () => iam.self.reauthentication(own)
            // no password, an address never proven, no way in that asks again
            const nothing = yield* asked()
            const legacy = one<{ id: string }>(
              yield* runSql(sql`
              insert into auth_providers (tenant_id, code, type, name, config)
              values (${f.tenant}, 'legacy-campus', 'legacy-campus', 'Legacy', '{"renew": true}'::jsonb)
              returning id`),
            ).id
            yield* runSql(sql`
              insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject)
              values (${f.tenant}, ${f.person}, ${legacy}, 'legacy-ada')`)
            const unsafe = yield* asked()
            yield* runSql(
              sql`update auth_providers set config = '{"renew": true}' where id = ${f.door.id}`,
            )
            yield* runSql(sql`
              insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject)
              values (${f.tenant}, ${f.person}, ${f.door.id}, 'ada-at-campus')`)
            const again = yield* asked()
            yield* runSql(sql`update users set email_verified_at = now() where id = ${f.person}`)
            const address = yield* asked()
            yield* runSql(sql`
              insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject, credential_hash)
              values (${f.tenant}, ${f.person}, ${f.local.id}, null, 'digest')`)
            const password = yield* asked()
            return { nothing, unsafe, again, address, password }
          }),
        ),
      )
      expect(answer.nothing).toMatchObject({ method: 'unavailable', entrances: [] })
      expect(answer.unsafe).toMatchObject({ method: 'unavailable', entrances: [] })
      // the seeded session showed it a moment ago
      expect(answer.nothing.until).not.toBeNull()
      expect(answer.again).toMatchObject({
        method: 'sign-in',
        entrances: [
          {
            providerId: f.door.id,
            name: 'Campus',
            type: 'campus',
            href: '/api/auth/campus/campus/start?intent=reauthenticate',
          },
        ],
      })
      expect(answer.address).toMatchObject({ method: 'email', entrances: [] })
      expect(answer.password).toMatchObject({ method: 'password', entrances: [] })
    } finally {
      await db.dispose()
    }
  })
})

/** the type the driver-facing surface hands over, kept honest here */
const _shape: (provider: ResolvedProvider) => string = (provider) => provider.code

/** the newest session of the seeded person: the device it was made for, and how long it runs */
const newestSession = (person: string) =>
  Effect.map(
    runSql<{ device: string; runs: number }>(sql`
      select device, extract(epoch from expires_at - created_at)::int as runs from sessions
       where user_id = ${person} order by created_at desc, id desc limit 1`),
    (result) => result.rows[0]!,
  )

describe.runIf(postgresAvailable)('the device a session is signed in on', () => {
  it('is what the page said at the sign-in, and a shared one runs no longer than eight hours', async () => {
    const db = await createTestContext('flows-device-direct')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const signIn = (cookies: Record<string, string>) =>
              Effect.andThen(
                sessions
                  .completeLogin({ tenantId: f.tenant, providerId: f.local.id, userId: f.person })
                  .pipe(inBrowser(cookies)),
                newestSession(f.person),
              )
            return {
              shared: yield* signIn({ [SIGN_IN_DEVICE_COOKIE]: 'shared' }),
              personal: yield* signIn({}),
              unclear: yield* signIn({ [SIGN_IN_DEVICE_COOKIE]: 'yes-please' }),
            }
          }),
        ),
      )
      expect(answer.shared.device).toBe('shared')
      expect(answer.shared.runs).toBeLessThanOrEqual(8 * 3600)
      expect(answer.personal.device).toBe('personal')
      // anything that is not the one word is a personal device
      expect(answer.unclear.device).toBe('personal')
    } finally {
      await db.dispose()
    }
  })

  it('is what the flow recorded when it left, never what the request coming back carries', async () => {
    const db = await createTestContext('flows-device-redirect')
    try {
      const f = await seed(db.url)
      const answer = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const sessions = yield* LoginSessions
            const door = yield* resolve('campus')
            const leave = (cookies: Record<string, string>) =>
              sessions.startFlow({ provider: door, purpose: 'login' }).pipe(inBrowser(cookies))
            const arrive = (state: string, cookies: Record<string, string>) =>
              Effect.andThen(
                Effect.andThen(
                  sessions.consumeFlow({ provider: door, state }),
                  sessions.completeLogin({
                    tenantId: f.tenant,
                    providerId: door.providerId,
                    userId: f.person,
                  }),
                ).pipe(inBrowser({ qualy_flow: state, ...cookies })),
                newestSession(f.person),
              )
            // set out on a shared device; the way back carries no choice at all
            const fromShared = yield* leave({ [SIGN_IN_DEVICE_COOKIE]: 'shared' })
            const recorded = yield* runSql<{ device: string }>(
              sql`select device from auth_flows where id = ${fromShared.flowId}`,
            )
            const shared = yield* arrive(Redacted.value(fromShared.state), {})
            // set out on a personal one; the way back claims otherwise
            const fromPersonal = yield* leave({})
            const personal = yield* arrive(Redacted.value(fromPersonal.state), {
              [SIGN_IN_DEVICE_COOKIE]: 'shared',
            })
            return { recorded: recorded.rows[0]!.device, shared, personal }
          }),
        ),
      )
      expect(answer.recorded).toBe('shared')
      expect(answer.shared.device).toBe('shared')
      expect(answer.personal.device).toBe('personal')
    } finally {
      await db.dispose()
    }
  })
})
