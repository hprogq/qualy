import { createServer } from 'node:http'
import { NodeHttpServer } from '@effect/platform-node'
import { Deferred, Effect, Exit, Fiber, Layer, Scope } from 'effect'
import { HttpRouter } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/plugin'
import { requestContext } from '@qualy/api-kit/request'
import { type LoginDriver, registerLoginDriver } from '@qualy/auth-contract/login'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { type Orm, transaction, withDatabase } from '@qualy/plugin-database/server'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { memoryMailBackend } from '@qualy/plugin-mail/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { literal } from '@qualy/text'
import { identityApiGroup } from '../src/api.ts'
import { lockTenant } from '../src/server/db.ts'
import { EmailFlows } from '../src/server/email-flows.ts'
import { identityApiHandlers } from '../src/server/http/identity.ts'
import { PeopleChangeCatalog } from '@qualy/auth-contract/changes'
import { Iam } from '../src/server/index.ts'
import { HARD_LIMITS } from '../src/server/limiter.ts'
import { noticeFor } from '../src/server/mail.ts'
import { layer as sessionLayer } from '../src/server/session.ts'
import { hashSessionToken } from '../src/session.ts'
import { authClosure } from './support/closure.ts'
import {
  freshSession,
  MAILPIT,
  mailpitAvailable,
  ok,
  one,
  passwordDoor,
  PUBLIC_URL,
  seed,
  stack,
  tagOf,
  tokenFrom,
} from './support/email-accounts.ts'
import { reauthenticated } from './support/reauthenticated.ts'

// An address proven, changed, and told of the change.

/** where the administrator's screen reaches the api, for the one case that goes over http */
const adminPort = 3237

/** no other plugin keeps anything of these people */
const nobodyElse = Layer.succeed(PeopleChangeCatalog, { effectsOf: () => Effect.succeed([]) })

describe.runIf(postgresAvailable)('an email address', () => {
  it('is proven by a link to it, and only while it is still the address on file', async () => {
    const db = await createTestContext('email-verify')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const lin = f.as(f.lin, f.linHere)
            const first = yield* flows.requestVerification(lin, 'zh-CN')
            const link = yield* Effect.promise(() => tokenFrom(mail, 'lin@school.edu'))
            yield* flows.redeemVerification(link.token)
            const verified = yield* runSql<{ verified: boolean }>(
              sql`select email_verified_at is not null as verified from users where id = ${f.lin}`,
            )
            const again = yield* flows.requestVerification(lin, 'zh-CN')

            // a link to an address that has since been replaced proves nothing
            yield* runSql(sql`update users set email_verified_at = null where id = ${f.lin}`)
            yield* flows.requestVerification(lin, 'en-US')
            const stale = yield* Effect.promise(() => tokenFrom(mail, 'lin@school.edu'))
            yield* runSql(sql`update users set email = 'lin.moved@school.edu' where id = ${f.lin}`)
            const refused = yield* Effect.result(flows.redeemVerification(stale.token))
            return {
              first,
              link,
              verified: verified.rows[0]!.verified,
              again,
              refused,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer.first).toEqual({ sent: true })
      expect(answer.link.subject).toBe('验证您的邮箱')
      expect(answer.link.url.pathname).toBe('/confirm-email')
      expect(new URLSearchParams(answer.link.url.hash.slice(1)).get('purpose')).toBe('verify')
      expect(answer.verified).toBe(true)
      expect(answer.again).toEqual({ sent: false })
      expect(tagOf(answer.refused)).toBe('AUTH_CHALLENGE_INVALID')
    } finally {
      await db.dispose()
    }
  })

  it('is proven at an administrator’s asking, out of the person’s own allowance, and only by the link', async () => {
    const db = await createTestContext('email-verify-by-administrator')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            const role = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
                values (${f.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id)
              values (${f.tenant}, ${f.admin}, ${role})`)
            const admin = f.as(f.admin, f.adminHere)
            const lin = f.as(f.lin, f.linHere)
            const askFor = (as: Principal, userId: string) =>
              flows.requestVerificationFor(
                f.tenant,
                userId,
                'zh-CN',
                iam.users.accountGuard(f.tenant, userId, as),
              )
            const first = yield* askFor(admin, f.lin)
            const link = yield* Effect.promise(() => tokenFrom(mail, 'lin@school.edu'))
            // asking is not proving: the address stands unproven until followed
            const before = yield* runSql<{ verified: boolean }>(
              sql`select email_verified_at is not null as verified from users where id = ${f.lin}`,
            )
            // Lin's own asks and the administrator's come out of one allowance
            for (let asked = 1; asked < HARD_LIMITS.mailBySelf.limit; asked += 1) {
              yield* flows.requestVerification(lin, 'zh-CN')
            }
            const spent = yield* Effect.result(askFor(admin, f.lin))
            // somebody with no authority over the person learns nothing of them
            const stranger = yield* Effect.result(askFor(lin, f.ada))
            const nobody = yield* Effect.result(
              askFor(admin, '00000000-0000-7000-8000-000000000000'),
            )
            // an address already proven is not sent anything
            const proven = yield* askFor(admin, f.ada)
            // a link is followed as the person's own would be: the newest,
            // which retired every older one
            const latest = yield* Effect.promise(() => tokenFrom(mail, 'lin@school.edu'))
            yield* flows.redeemVerification(latest.token)
            const after = yield* runSql<{ verified: boolean }>(
              sql`select email_verified_at is not null as verified from users where id = ${f.lin}`,
            )
            return {
              first,
              link,
              before: before.rows[0]!.verified,
              spent,
              stranger,
              nobody,
              proven,
              after: after.rows[0]!.verified,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer.first).toEqual({ sent: true })
      // worded as asked for by somebody else, to the same page as their own
      expect(answer.link.subject).toBe('请验证您的邮箱')
      expect(answer.link.url.pathname).toBe('/confirm-email')
      expect(answer.before).toBe(false)
      expect(tagOf(answer.spent)).toBe('TOO_MANY_ATTEMPTS')
      expect(tagOf(answer.stranger)).toBe('ACCESS_DENIED')
      expect(tagOf(answer.nobody)).toBe('ACCESS_DENIED')
      expect(answer.proven).toEqual({ sent: false })
      expect(answer.after).toBe(true)
    } finally {
      await db.dispose()
    }
  })

  it('changes only once the new one is proven, and never to an address somebody has', async () => {
    const db = await createTestContext('email-change')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ada = f.as(f.ada, f.adaHere)
            const taken = yield* Effect.result(
              flows.requestChange(ada, { newEmail: 'LIN@school.edu', locale: 'en-US' }),
            )
            const system = yield* Effect.result(
              flows.requestChange(f.as(f.admin, f.adminHere), {
                newEmail: 'root2@school.edu',
                locale: 'en-US',
              }),
            )
            // two reset links out to the old address, which is about to stop being hers
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            yield* flows.requestChange(ada, { newEmail: 'Ada.New@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada.new@school.edu'))
            const before = yield* runSql<{ email: string }>(
              sql`select email from users where id = ${f.ada}`,
            )
            yield* flows.redeemChange(link.token)
            const resetsOpen = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from user_email_challenges
                   where user_id = ${f.ada} and purpose = 'reset' and consumed_at is null`,
            )
            const after = yield* runSql<{ email: string; verified: boolean }>(
              sql`select email, email_verified_at is not null as verified from users where id = ${f.ada}`,
            )
            const audited = yield* runSql<{ action_code: string; actor_user_id: string }>(
              sql`select action_code, actor_user_id from audit_events where target_id = ${f.ada}`,
            )
            return {
              taken,
              system,
              before: before.rows[0]!.email,
              after: after.rows[0]!,
              audited: audited.rows,
              resetsOpen: resetsOpen.rows[0]!.count,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(tagOf(answer.taken)).toBe('USER_EMAIL_CONFLICT')
      expect(tagOf(answer.system)).toBe('SYSTEM_ACCOUNT_PROTECTED')
      // the old address stood until the link was followed
      expect(answer.before).toBe('ada@school.edu')
      expect(answer.after).toEqual({ email: 'ada.new@school.edu', verified: true })
      // links to the old address are links to somebody else's inbox now
      expect(answer.resetsOpen).toBe(0)
      expect(answer.audited).toEqual([{ action_code: 'auth.user.update', actor_user_id: f.ada }])
    } finally {
      await db.dispose()
    }
  })

  it('tells the address it leaves, and signs out everywhere but where the link was followed', async () => {
    const db = await createTestContext('email-change-aftermath')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      /** the last message sent to an address that carries no link */
      const noticeTo = (to: string) =>
        vi.waitFor(
          () => {
            const found = mail.outbox
              .filter((message) => message.to === to && !message.text.includes('https://'))
              .at(-1)
            if (found === undefined) throw new Error(`no notice to ${to} yet`)
            return found
          },
          { timeout: 3_000 },
        )
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ada = f.as(f.ada, f.adaHere)
            // followed in one of Ada's own sessions
            yield* flows.requestChange(ada, { newEmail: 'ada.new@school.edu', locale: 'en-US' })
            const first = yield* Effect.promise(() => tokenFrom(mail, 'ada.new@school.edu'))
            yield* flows.redeemChange(first.token, { locale: 'zh-CN', viewer: ada })
            const kept = yield* runSql<{ id: string }>(
              sql`select id from sessions where user_id = ${f.ada}`,
            )
            const told = yield* Effect.promise(() => noticeTo('ada@school.edu'))
            // and followed where nobody, or somebody else, is signed in
            yield* flows.requestChange(ada, { newEmail: 'ada.third@school.edu', locale: 'en-US' })
            const second = yield* Effect.promise(() => tokenFrom(mail, 'ada.third@school.edu'))
            yield* flows.redeemChange(second.token, { viewer: f.as(f.lin, f.linHere) })
            const left = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from sessions where user_id = ${f.ada}`,
            )
            const toldAgain = yield* Effect.promise(() => noticeTo('ada.new@school.edu'))
            const lin = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from sessions where user_id = ${f.lin}`,
            )
            return {
              kept: kept.rows.map((row) => row.id),
              told: told.subject,
              left: left.rows[0]!.count,
              toldAgain: toldAgain.subject,
              lin: lin.rows[0]!.count,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        kept: [f.adaHere],
        told: '账号邮箱已更改',
        left: 0,
        // followed with no language known, so said in the product's own
        toldAgain: '账号邮箱已更改',
        // somebody else's session is nobody's business here
        lin: 1,
      })
    } finally {
      await db.dispose()
    }
  })

  it('does not change once the account has been taken back, however that was done', async () => {
    const db = await createTestContext('email-change-taken-back')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            // an administrator who may do what taking an account back takes
            const role = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
                values (${f.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id)
              values (${f.tenant}, ${f.admin}, ${role})`)
            const admin = f.as(f.admin, f.adminHere)
            // whoever holds one of Ada's sessions asks to move her address
            // somewhere of theirs, and then Ada or an administrator acts; a
            // session of hers they hold each time, which showed it was hers
            // a moment before
            const stolen = () =>
              Effect.gen(function* () {
                const opened = yield* freshSession(f.tenant, f.ada, f.local)
                yield* reauthenticated(opened)
                return f.as(f.ada, opened)
              })
            const version = () =>
              Effect.map(
                runSql<{ version: number }>(sql`select version from users where id = ${f.ada}`),
                (result) => result.rows[0]!.version,
              )
            const afterwards = Effect.fn('afterwards')(function* (
              takeBack: Effect.Effect<unknown, unknown, EmailFlows | Iam | Orm>,
            ) {
              yield* flows.requestChange(yield* stolen(), {
                newEmail: 'thief@elsewhere.example',
                locale: 'en-US',
              })
              const link = yield* Effect.promise(() => tokenFrom(mail, 'thief@elsewhere.example'))
              mail.outbox.length = 0
              yield* takeBack
              return tagOf(yield* Effect.result(flows.redeemChange(link.token)))
            })
            const ownPassword = yield* afterwards(
              flows.setPassword(f.as(f.ada, f.adaHere), {
                currentPassword: 'ada-password',
                newPassword: 'fresh password',
              }),
            )
            const replaced = yield* afterwards(
              iam.users.putBinding(f.tenant, f.ada, f.local, { secret: 'another password' }, admin),
            )
            const revoked = yield* afterwards(
              iam.users.revokeBinding(f.tenant, f.ada, f.local, admin),
            )
            const disabled = yield* afterwards(
              Effect.gen(function* () {
                yield* iam.users.setStatus(
                  f.tenant,
                  f.ada,
                  { status: 'disabled', expectedVersion: yield* version() },
                  admin,
                )
                yield* iam.users.setStatus(
                  f.tenant,
                  f.ada,
                  { status: 'active', expectedVersion: yield* version() },
                  admin,
                )
              }),
            )
            const email = yield* runSql<{ email: string }>(
              sql`select email from users where id = ${f.ada}`,
            )
            return { ownPassword, replaced, revoked, disabled, email: email.rows[0]!.email }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        ownPassword: 'AUTH_CHALLENGE_INVALID',
        replaced: 'AUTH_CHALLENGE_INVALID',
        revoked: 'AUTH_CHALLENGE_INVALID',
        disabled: 'AUTH_CHALLENGE_INVALID',
        email: 'ada@school.edu',
      })
    } finally {
      await db.dispose()
    }
  })

  it('does not change once its owner signs the other sessions out', async () => {
    const db = await createTestContext('email-change-signed-out')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            const ada = f.as(f.ada, f.adaHere)
            const another = () =>
              Effect.gen(function* () {
                const opened = yield* runSql<{ id: string }>(sql`
                  insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
                  values (${f.tenant}, ${f.ada}, ${f.local}, md5(random()::text) || md5(random()::text),
                          now() + interval '1 day')
                  returning id`)
                yield* reauthenticated(opened.rows[0]!.id)
                return opened.rows[0]!.id
              })
            // whoever holds one of Ada's sessions asks to move her address,
            // and Ada signs that session out, or every session but hers
            const afterwards = Effect.fn('afterwards')(function* (
              stolen: string,
              signOut: Effect.Effect<unknown, unknown, EmailFlows | Iam | Orm>,
            ) {
              yield* flows.requestChange(f.as(f.ada, stolen), {
                newEmail: 'thief@elsewhere.example',
                locale: 'en-US',
              })
              const link = yield* Effect.promise(() => tokenFrom(mail, 'thief@elsewhere.example'))
              mail.outbox.length = 0
              yield* signOut
              return tagOf(yield* Effect.result(flows.redeemChange(link.token)))
            })
            const one = yield* afterwards(
              f.adaElsewhere,
              iam.selfSecurity.endSession(ada, f.adaElsewhere),
            )
            const others = yield* afterwards(
              yield* another(),
              iam.selfSecurity.endOtherSessions(ada),
            )
            const email = yield* runSql<{ email: string }>(
              sql`select email from users where id = ${f.ada}`,
            )
            return { one, others, email: email.rows[0]!.email }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        one: 'AUTH_CHALLENGE_INVALID',
        others: 'AUTH_CHALLENGE_INVALID',
        email: 'ada@school.edu',
      })
    } finally {
      await db.dispose()
    }
  })

  it('does not change after its owner unbinds the account that requested the move', async () => {
    const db = await createTestContext('email-change-unbound')
    const mail = memoryMailBackend()
    const hub: LoginDriver = {
      type: 'hub',
      presentation: { mode: 'redirect', href: () => '/nowhere' },
      provisioning: { mode: 'tenant-managed', entrance: { label: literal('Hub'), fields: [] } },
      resolution: { mode: 'binding-subject' },
      binding: { mode: 'self', start: () => '/nowhere' },
    }
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            const provider = one<{ id: string }>(
              yield* runSql(sql`
              insert into auth_providers (tenant_id, code, type, name)
              values (${f.tenant}, 'hub', 'hub', 'Hub') returning id`),
            ).id
            const binding = one<{ id: string }>(
              yield* runSql(sql`
              insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject)
              values (${f.tenant}, ${f.ada}, ${provider}, 'ada-external') returning id`),
            ).id
            const externalSession = one<{ id: string }>(
              yield* runSql(sql`
              insert into sessions (tenant_id, user_id, auth_provider_id, auth_binding_id, token_hash, expires_at)
              values (${f.tenant}, ${f.ada}, ${provider}, ${binding}, repeat('e', 64), now() + interval '1 day')
              returning id`),
            ).id
            yield* reauthenticated(externalSession)
            yield* flows.requestChange(f.as(f.ada, externalSession), {
              newEmail: 'pending@elsewhere.example',
              locale: 'en-US',
            })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'pending@elsewhere.example'))
            const unbound = yield* iam.self.unbind(f.as(f.ada, f.adaHere), provider)
            const ended = one<{ count: number }>(
              yield* runSql(sql`
              select count(*)::int as count from sessions where id = ${externalSession}`),
            ).count
            const redeemed = tagOf(yield* Effect.result(flows.redeemChange(link.token)))
            const email = one<{ email: string }>(
              yield* runSql(sql`
              select email from users where id = ${f.ada}`),
            ).email
            return { unbound, ended, redeemed, email }
          }).pipe(
            Effect.provide(
              stack(
                db.url,
                mail.backend,
                captchaLayer,
                [],
                PUBLIC_URL,
                Layer.merge(passwordDoor, registerLoginDriver(hub)),
              ),
            ),
          ),
        ),
      )
      expect(answer).toEqual({
        unbound: { signedOut: false },
        ended: 0,
        redeemed: 'AUTH_CHALLENGE_INVALID',
        email: 'ada@school.edu',
      })
    } finally {
      await db.dispose()
    }
  })

  it('does not change once its owner signs that session out, even while the move is still being asked for', async () => {
    const db = await createTestContext('email-change-signed-out-racing')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            const withDb = yield* withDatabase
            const ada = f.as(f.ada, f.adaHere)
            // whoever holds another of Ada's sessions is asking to move her
            // address: under the tenant's lock, the link written, not yet
            // committed
            const asked = yield* Deferred.make<void>()
            const release = yield* Deferred.make<void>()
            const asking = yield* withDb(
              transaction(
                Effect.gen(function* () {
                  yield* lockTenant(f.tenant)
                  yield* flows.requestChange(f.as(f.ada, f.adaElsewhere), {
                    newEmail: 'thief@elsewhere.example',
                    locale: 'en-US',
                  })
                  yield* Deferred.succeed(asked, undefined)
                  yield* Deferred.await(release)
                }),
              ),
            ).pipe(Effect.forkChild)
            yield* Deferred.await(asked)
            // and Ada signs that session out, right then
            const signingOut = yield* iam.selfSecurity
              .endSession(ada, f.adaElsewhere)
              .pipe(Effect.forkChild)
            yield* Effect.sleep('1 second')
            yield* Deferred.succeed(release, undefined)
            yield* Fiber.join(asking)
            yield* Fiber.join(signingOut)
            const link = yield* Effect.promise(() => tokenFrom(mail, 'thief@elsewhere.example'))
            const redeemed = tagOf(yield* Effect.result(flows.redeemChange(link.token)))
            const email = yield* runSql<{ email: string }>(
              sql`select email from users where id = ${f.ada}`,
            )
            return { redeemed, email: email.rows[0]!.email }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({ redeemed: 'AUTH_CHALLENGE_INVALID', email: 'ada@school.edu' })
    } finally {
      await db.dispose()
    }
  })

  it('tells the proven address an administrator moved the account from, and only what happened', async () => {
    const db = await createTestContext('email-change-by-administrator')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            const role = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
                values (${f.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id)
              values (${f.tenant}, ${f.admin}, ${role})`)
            const admin = f.as(f.admin, f.adminHere)
            const version = (userId: string) =>
              Effect.map(
                runSql<{ version: number }>(sql`select version from users where id = ${userId}`),
                (result) => result.rows[0]!.version,
              )
            // Ada's address was proven, and she signs in with a password
            const ada = yield* iam.users.update(
              f.tenant,
              f.ada,
              { email: 'ada.moved@school.edu' },
              yield* version(f.ada),
              admin,
            )
            // Lin's never was: nobody there to tell
            const lin = yield* iam.users.update(
              f.tenant,
              f.lin,
              { email: 'lin.moved@school.edu' },
              yield* version(f.lin),
              admin,
            )
            // a name is not an address
            const renamed = yield* iam.users.update(
              f.tenant,
              f.ada,
              { displayName: 'Ada L.' },
              yield* version(f.ada),
              admin,
            )
            yield* flows.tellAddressLeft(f.tenant, { ...ada.addressLeft!, locale: 'en-US' })
            yield* flows.tellAddressLeft(f.tenant, {
              to: 'quiet@school.edu',
              signedOut: false,
              locale: 'en-US',
            })
            // sent on a fiber of their own: read while the flows still stand
            const sentTo = (to: string) =>
              Effect.promise(() =>
                vi.waitFor(
                  () => {
                    const found = mail.outbox.find((message) => message.to === to)
                    if (found === undefined) throw new Error(`nothing told to ${to} yet`)
                    return found
                  },
                  { timeout: 3_000 },
                ),
              )
            return {
              ada: ada.addressLeft,
              lin: lin.addressLeft,
              renamed: renamed.addressLeft,
              told: yield* sentTo('ada@school.edu'),
              quiet: yield* sentTo('quiet@school.edu'),
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toMatchObject({
        ada: { to: 'ada@school.edu', signedOut: true },
        lin: undefined,
        renamed: undefined,
      })
      expect(answer.told.subject).toBe('An administrator changed your account email')
      expect(answer.told.text).toContain('signed out')
      // nobody was signed out, so the message does not say anybody was
      expect(answer.quiet.text).not.toContain('signed out')
    } finally {
      await db.dispose()
    }
  })

  // The notice is sent by the handler once the change has committed, from
  // what the service hands back: a handler that stopped reading it would
  // leave the one place an unasked-for move is noticed silent.
  it('tells the old address when an administrator moves it over the api, in the language asked for', async () => {
    const db = await createTestContext('email-change-by-administrator-http')
    const mail = memoryMailBackend()
    const scope = await Effect.runPromise(Scope.make())
    try {
      const f = await seed(db.url)
      const services = stack(db.url, mail.backend)
      const application = HttpRouter.serve(
        HttpApiBuilder.layer(Api.local(identityApiGroup)).pipe(
          Layer.provide(
            identityApiHandlers.pipe(Layer.provide(sessionLayer.pipe(Layer.provide(services)))),
          ),
        ),
        { middleware: requestContext() },
      ).pipe(
        Layer.provide(nobodyElse),
        Layer.provide(services),
        Layer.provide(NodeHttpServer.layer(createServer, { port: adminPort })),
      )
      await Effect.runPromise(Layer.buildWithScope(application, scope))
      const token = 'administrator-over-http'
      await Effect.runPromise(
        Effect.gen(function* () {
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
              values (${f.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.admin}, ${role})`)
          const session = one<{ id: string }>(
            yield* runSql(sql`
              insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
              values (${f.tenant}, ${f.admin}, ${f.local}, ${hashSessionToken(token)},
                      now() + interval '1 day')
              returning id`),
          ).id
          yield* reauthenticated(session)
        }).pipe(Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure }))),
      )
      const versionOf = (userId: string) =>
        Effect.runPromise(
          Effect.map(
            runSql<{ version: number }>(sql`select version from users where id = ${userId}`),
            (result) => result.rows[0]!.version,
          ).pipe(Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure }))),
        )
      const patch = async (userId: string, fields: Record<string, string>) =>
        fetch(`http://127.0.0.1:${adminPort}${QUALY_API_PREFIX}/iam/users/${userId}`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            cookie: `qualy_session=${token}`,
            'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
          },
          body: JSON.stringify({ version: await versionOf(userId), ...fields }),
        })

      // Lin's address was never proven: nobody there to tell
      const lin = await patch(f.lin, { email: 'lin.moved@school.edu' })
      // a name is not an address
      const renamed = await patch(f.ada, { displayName: 'Ada L.' })
      // Ada's was, and she signs in with a password
      const moved = await patch(f.ada, { email: 'ada.moved@school.edu' })
      expect([lin.status, renamed.status, moved.status]).toEqual([200, 200, 200])

      const told = await vi.waitFor(
        () => {
          const found = mail.outbox.filter((message) => message.to === 'ada@school.edu')
          if (found.length === 0) throw new Error('nothing told to ada@school.edu yet')
          return found
        },
        { timeout: 3_000 },
      )
      const expected = noticeFor('email-changed-by-administrator', 'zh-CN', {
        to: 'ada@school.edu',
        workspace: 'D',
        origin: null,
        signedOut: true,
      })
      expect(told).toHaveLength(1)
      expect(told[0]!.subject).toBe(expected.subject)
      expect(mail.outbox.filter((message) => message.to === 'lin@school.edu')).toEqual([])
    } finally {
      await Effect.runPromise(Scope.close(scope, Exit.void))
      await db.dispose()
    }
  })

  // Asked from one's own record rather than one's own page, a link to one's
  // own address is still the person's own asking, and says so.
  it('words a link to one’s own address as one’s own, from one’s own record over the api', async () => {
    const db = await createTestContext('email-verify-own-record-http')
    const mail = memoryMailBackend()
    const scope = await Effect.runPromise(Scope.make())
    try {
      const f = await seed(db.url)
      const services = stack(db.url, mail.backend)
      const application = HttpRouter.serve(
        HttpApiBuilder.layer(Api.local(identityApiGroup)).pipe(
          Layer.provide(
            identityApiHandlers.pipe(Layer.provide(sessionLayer.pipe(Layer.provide(services)))),
          ),
        ),
        { middleware: requestContext() },
      ).pipe(
        Layer.provide(nobodyElse),
        Layer.provide(services),
        Layer.provide(NodeHttpServer.layer(createServer, { port: adminPort })),
      )
      await Effect.runPromise(Layer.buildWithScope(application, scope))
      const token = 'administrator-own-record'
      await Effect.runPromise(
        Effect.gen(function* () {
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
              values (${f.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.admin}, ${role})`)
          yield* runSql(sql`update users set email_verified_at = null where id = ${f.admin}`)
          yield* runSql(sql`
            insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
            values (${f.tenant}, ${f.admin}, ${f.local}, ${hashSessionToken(token)},
                    now() + interval '1 day')`)
        }).pipe(Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure }))),
      )
      const asked = await fetch(
        `http://127.0.0.1:${adminPort}${QUALY_API_PREFIX}/iam/users/${f.admin}/email-verifications`,
        {
          method: 'POST',
          headers: {
            cookie: `qualy_session=${token}`,
            'accept-language': 'zh-CN,zh;q=0.9',
          },
        },
      )
      expect(asked.status).toBe(200)
      const link = await tokenFrom(mail, 'root@school.edu')
      // the person's own wording, not the one that says an administrator asked
      expect(link.subject).toBe('验证您的邮箱')
    } finally {
      await Effect.runPromise(Scope.close(scope, Exit.void))
      await db.dispose()
    }
  })

  // A page of somebody's sessions is read on from the cursor it handed out,
  // for them and nobody else: a cursor carried to another person's list is
  // refused rather than read as a place in theirs.
  it('refuses one person’s session cursor on another person’s sessions, over the api', async () => {
    const db = await createTestContext('person-sessions-cursor-http')
    const mail = memoryMailBackend()
    const scope = await Effect.runPromise(Scope.make())
    try {
      const f = await seed(db.url)
      const services = stack(db.url, mail.backend)
      const application = HttpRouter.serve(
        HttpApiBuilder.layer(Api.local(identityApiGroup)).pipe(
          Layer.provide(
            identityApiHandlers.pipe(Layer.provide(sessionLayer.pipe(Layer.provide(services)))),
          ),
        ),
        { middleware: requestContext() },
      ).pipe(
        Layer.provide(nobodyElse),
        Layer.provide(services),
        Layer.provide(NodeHttpServer.layer(createServer, { port: adminPort })),
      )
      await Effect.runPromise(Layer.buildWithScope(application, scope))
      const token = 'administrator-reading-sessions'
      await Effect.runPromise(
        Effect.gen(function* () {
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
              values (${f.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.admin}, ${role})`)
          yield* runSql(sql`
            insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
            values (${f.tenant}, ${f.admin}, ${f.local}, ${hashSessionToken(token)},
                    now() + interval '1 day')`)
        }).pipe(Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure }))),
      )
      const read = (userId: string, query: string) =>
        fetch(
          `http://127.0.0.1:${adminPort}${QUALY_API_PREFIX}/iam/users/${userId}/sessions?${query}`,
          { headers: { cookie: `qualy_session=${token}` } },
        )
      const first = await read(f.ada, 'limit=1')
      expect(first.status).toBe(200)
      const cursor = ((await first.json()) as { nextCursor: string | null }).nextCursor
      expect(cursor).not.toBeNull()
      // on for Ada, it reads her next page
      expect((await read(f.ada, `limit=1&cursor=${encodeURIComponent(cursor!)}`)).status).toBe(200)
      // carried to Lin, it is nobody's place in Lin's list
      const carried = await read(f.lin, `limit=1&cursor=${encodeURIComponent(cursor!)}`)
      expect(carried.status).toBe(400)
    } finally {
      await Effect.runPromise(Scope.close(scope, Exit.void))
      await db.dispose()
    }
  })

  it('says an address is somebody else’s only as often as it would send a link', async () => {
    const db = await createTestContext('email-change-probe')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const { limit } = HARD_LIMITS.mailBySelf
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ada = f.as(f.ada, f.adaHere)
            const answers: (string | undefined)[] = []
            for (let asked = 0; asked <= limit; asked += 1) {
              answers.push(
                tagOf(
                  yield* Effect.result(
                    flows.requestChange(ada, { newEmail: 'lin@school.edu', locale: 'en-US' }),
                  ),
                ),
              )
            }
            return answers
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual([
        ...Array.from({ length: limit }, () => 'USER_EMAIL_CONFLICT'),
        'TOO_MANY_ATTEMPTS',
      ])
      expect(mail.outbox).toEqual([])
    } finally {
      await db.dispose()
    }
  })

  it('spends a link that could not be mailed, and says so', async () => {
    const db = await createTestContext('email-not-sent')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      mail.failWith('unavailable')
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const refused = yield* Effect.result(
              flows.requestVerification(f.as(f.lin, f.linHere), 'en-US'),
            )
            const open = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from user_email_challenges where consumed_at is null`,
            )
            return { refused, open: open.rows[0]!.count }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(tagOf(answer.refused)).toBe('AUTH_MAIL_NOT_SENT')
      expect(answer.open).toBe(0)
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('a deployment with no address to write links with', () => {
  it('leaves no link open and counts nothing, and answers a reset as it answers anybody', async () => {
    const db = await createTestContext('email-no-origin')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const verify = yield* Effect.result(
              flows.requestVerification(f.as(f.lin, f.linHere), 'en-US'),
            )
            const change = yield* Effect.result(
              flows.requestChange(f.as(f.ada, f.adaHere), {
                newEmail: 'ada.new@school.edu',
                locale: 'en-US',
              }),
            )
            // Ada has a proven address and a password; nobody has the other
            const known = yield* Effect.result(
              flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' }),
            )
            const unknown = yield* Effect.result(
              flows.requestReset({ email: 'nobody@school.edu', locale: 'en-US' }),
            )
            const open = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from user_email_challenges where consumed_at is null`,
            )
            const counted = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from auth_rate_limit_buckets
                   where scope = ${HARD_LIMITS.mailBySelf.scope}`,
            )
            return {
              verify: tagOf(verify),
              change: tagOf(change),
              known: known._tag,
              unknown: unknown._tag,
              open: open.rows[0]!.count,
              counted: counted.rows[0]!.count,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend, captchaLayer, [], null))),
        ),
      )
      expect(answer).toEqual({
        verify: 'AUTH_MAIL_NOT_SENT',
        change: 'AUTH_MAIL_NOT_SENT',
        known: 'Success',
        unknown: 'Success',
        open: 0,
        counted: 0,
      })
      expect(mail.outbox).toEqual([])
    } finally {
      await db.dispose()
    }
  })
})
if (!mailpitAvailable && process.env['QUALY_REQUIRE_MAILPIT_TESTS'] === '1') {
  throw new Error(`the reset-by-mail suite is required but Mailpit is unreachable at ${MAILPIT}`)
}
