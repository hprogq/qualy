import { askedAt } from '@qualy/api-kit/testkit'
import type { DemoAccount } from '../../src/server/demo-accounts.ts'
import { Cause, Deferred, Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { expect, vi } from 'vitest'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import {
  type AuthBindingDeclaration,
  type LoginDriver,
  loginDriversLayer,
  registerLoginDriver,
} from '@qualy/auth-contract/login'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { permissions as authPermissions } from '@qualy/plugin-auth/permissions'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { mailerLayerWith, memoryMailBackend } from '@qualy/plugin-mail/testkit'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import type { Principal } from '@qualy/rbac-contract'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { booted } from '@qualy/rbac-contract/testkit'
import { literal } from '@qualy/text'
import { userActions } from '../../src/actions.ts'
import { SYSTEM_ACCOUNT_USER_TYPE } from '../../src/constants.ts'
import { AuthConfig } from '../../src/server/auth-config.ts'
import { emailFlowsLayer } from '../../src/server/email-flows.ts'
import { serviceLayer as authLayer } from '../../src/server/index.ts'
import { authClosure } from './closure.ts'
import { reauthenticated } from './reauthenticated.ts'
import { acceptable, standInChecks } from './secret-checks.ts'

// What goes through somebody's inbox: a link to set a password, to prove an
// address, to move to a new one - and changing one's own password. The mail
// is kept in memory and read back; the password is a digest a test can
// read, because what is being checked is who may set one, not argon2.

export const localBinding = {
  mode: 'managed',
  secret: { label: { kind: 'literal', value: 'Password' }, minLength: 8, maxLength: 64 },
  // a stand-in judge: long enough, and not the person's own address
  prepare: ({ secret, subject }) =>
    Effect.succeed(
      acceptable(standInChecks(secret, subject))
        ? { ok: true as const, credentialHash: `digest:${secret}` }
        : { ok: false as const, checks: standInChecks(secret, subject) },
    ),
  assess: ({ secret, subject }) => Effect.succeed(standInChecks(secret, subject)),
  verify: ({ secret, credentialHash }) => Effect.succeed(credentialHash === `digest:${secret}`),
} satisfies AuthBindingDeclaration

export const localDriver = {
  type: 'local',
  presentation: { mode: 'redirect', href: () => '/nowhere' },
  provisioning: { mode: 'system-singleton', code: 'local', label: literal('Password') },
  resolution: { mode: 'user-field', field: 'email' },
  binding: localBinding,
} satisfies LoginDriver

export const passwordDoor = registerLoginDriver(localDriver)

/**
 * The same door, counting every digest it is asked for; one it would take
 * is held until the gate opens, and says so when it starts.
 */
export const countingDoor = (
  made: { count: number },
  started: Deferred.Deferred<void>,
  gate: Deferred.Deferred<void>,
) =>
  registerLoginDriver({
    ...localDriver,
    binding: {
      ...localBinding,
      prepare: (input) =>
        Effect.gen(function* () {
          made.count += 1
          const judged = yield* localBinding.prepare(input)
          if (!judged.ok) return judged
          yield* Deferred.succeed(started, undefined)
          yield* Deferred.await(gate)
          return judged
        }),
    },
  })

export const PUBLIC_URL = 'https://qualy.example.edu'
/** and the institution these accounts are of */
export const LAW_URL = 'https://law.qualy.example.edu'

export const stack = (
  url: string,
  backend: ReturnType<typeof memoryMailBackend>['backend'],
  captcha: typeof captchaLayer = captchaLayer,
  demoAccounts: readonly DemoAccount[] = [],
  publicUrl: string | null = PUBLIC_URL,
  door: typeof passwordDoor = passwordDoor,
) => {
  const services = booted(
    authLayer.pipe(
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
      Layer.provideMerge(captcha),
      Layer.provideMerge(secretsLayer),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, { entities: authClosure }),
          door.pipe(Layer.provideMerge(loginDriversLayer)),
          uiLayer,
          Layer.succeed(
            AuthConfig,
            AuthConfig.of({
              sessionTtlSeconds: 3600,
              secureCookies: false,
              sessionCookieName: 'qualy_session',
              ...(publicUrl === null
                ? {}
                : { addresses: { base: new URL(publicUrl), atIp: 'law' } }),
              demoAccounts,
            }),
          ),
        ),
      ),
    ),
    { catalog: compileCatalog([{ owner: 'auth', permissions: authPermissions }]) },
  )
  return emailFlowsLayer.pipe(
    Layer.provideMerge(askedAt('law')),
    Layer.provideMerge(services),
    Layer.provideMerge(mailerLayerWith(backend)),
  )
}

export const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${Cause.pretty(exit.cause)}`)
}

export const tagOf = (result: { _tag: string; failure?: unknown }) =>
  result._tag === 'Failure' ? (result.failure as { _tag?: string })._tag : undefined

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

/**
 * Ada, whose address is proven and who has a password; Lin, whose address is
 * not proven and who has none; and the tenant's system account.
 */
export const seed = (url: string) =>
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
      const person = (name: string, email: string, type: string, verified: boolean) =>
        Effect.map(
          runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email, email_verified_at)
            values (${tenant}, ${name}, ${type}, ${root}, ${email}, ${verified ? sql`now()` : null})
            returning id`),
          (result) => one<{ id: string }>(result).id,
        )
      const admin = yield* person('Admin', 'root@school.edu', system, true)
      const ada = yield* person('Ada', 'ada@school.edu', staff, true)
      const lin = yield* person('Lin', 'lin@school.edu', staff, false)
      const local = one<{ id: string }>(
        yield* runSql(sql`
          insert into auth_providers (tenant_id, code, type, name, is_system, sort_order)
          values (${tenant}, 'local', 'local', 'Local', true, 0) returning id`),
      ).id
      for (const [userId, secret] of [
        [admin, 'admin-password'],
        [ada, 'ada-password'],
      ] as const) {
        yield* runSql(sql`
          insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject, credential_hash)
          values (${tenant}, ${userId}, ${local}, null, ${`digest:${secret}`})`)
      }
      const session = (userId: string, mark: string) =>
        Effect.map(
          runSql(sql`
            insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
            values (${tenant}, ${userId}, ${local}, repeat(${mark}, 64), now() + interval '1 day')
            returning id`),
          (result) => one<{ id: string }>(result).id,
        )
      const adaHere = yield* session(ada, 'a')
      const adaElsewhere = yield* session(ada, 'b')
      const linHere = yield* session(lin, 'c')
      const adminHere = yield* session(admin, 'd')
      // each showed it is its owner's a moment ago; a suite about asking
      // for that opens a session of its own
      for (const opened of [adaHere, adaElsewhere, linHere, adminHere]) {
        yield* reauthenticated(opened)
      }
      return {
        tenant,
        admin,
        ada,
        lin,
        local,
        adaHere,
        adaElsewhere,
        linHere,
        adminHere,
        as: (userId: string, sessionId: string): Principal => ({
          tenantId: tenant,
          userId,
          sessionId,
        }),
      }
    }).pipe(Effect.provide(databaseFor(url, { migrations: 'off', entities: authClosure }))),
  )

export type Mailbox = ReturnType<typeof memoryMailBackend>

/** the token of the last link sent to an address, read out of the message */
export const tokenFrom = async (mail: Mailbox, to: string) => {
  const sent = await vi.waitFor(
    () => {
      const found = mail.outbox.filter((message) => message.to === to).at(-1)
      if (found === undefined) throw new Error(`nothing sent to ${to} yet`)
      return found
    },
    { timeout: 3_000 },
  )
  const link = /https:\/\/\S+/.exec(sent.text)?.[0]
  if (link === undefined) throw new Error(`no link in ${sent.text}`)
  const url = new URL(link)
  expect(url.searchParams.has('token')).toBe(false)
  expect(new URLSearchParams(url.hash.slice(1)).get('token')).toBeTruthy()
  return { url, token: new URLSearchParams(url.hash.slice(1)).get('token')!, subject: sent.subject }
}

/** a session of somebody's that has not shown it is theirs since it was opened */
export const freshSession = (tenant: string, userId: string, providerId: string) =>
  Effect.map(
    runSql<{ id: string }>(sql`
      insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
      values (${tenant}, ${userId}, ${providerId}, md5(random()::text) || md5(random()::text),
              now() + interval '1 day')
      returning id`),
    (result) => result.rows[0]!.id,
  )

export const MAILPIT = process.env['QUALY_TEST_MAILPIT_URL'] ?? 'http://127.0.0.1:8025'
export const mailpitAvailable = await fetch(`${MAILPIT}/api/v1/info`, {
  signal: AbortSignal.timeout(5_000),
})
  .then((response) => response.ok)
  .catch(() => false)
