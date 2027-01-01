import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { SystemAccounts } from '@qualy/auth-contract/system-account'
import type { Orm } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { memoryMailBackend } from '@qualy/plugin-mail/testkit'
import { EmailFlows } from '../src/server/email-flows.ts'
import { LAW_URL, ok, one, stack, tagOf, tokenFrom } from './support/email-accounts.ts'

// The account an institution begins with: made with its door, let in by a
// link somebody hands over, and handed to somebody else.

const tokenIn = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get('token')!

describe.runIf(postgresAvailable)('the account an institution begins with', () => {
  /** an institution with a root and nobody in it, and everything over it */
  const over = async <A, E>(
    name: string,
    body: (made: {
      readonly tenant: string
      readonly root: string
    }) => Effect.Effect<A, E, SystemAccounts | EmailFlows | Orm>,
    mail = memoryMailBackend(),
  ) => {
    const db = await createTestContext(name)
    try {
      return ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const tenant = one<{ id: string }>(
              yield* runSql(
                sql`insert into tenants (slug, name) values ('law', 'Law') returning id`,
              ),
            ).id
            const type = one<{ id: string }>(
              yield* runSql(
                sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
              ),
            ).id
            const root = one<{ id: string }>(
              yield* runSql(sql`
                insert into org_nodes (tenant_id, org_type_id, name, path, depth)
                values (${tenant}, ${type}, 'Law', 'r', 0) returning id`),
            ).id
            return yield* body({ tenant, root })
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
    } finally {
      await db.dispose()
    }
  }
  const reasonOf = <A, E extends { readonly reason: string }, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.map(Effect.flip(effect), ({ reason }) => reason)

  it('signs in by the address it was given once a password is set from a link, which proves nothing', () =>
    over('system-account', ({ tenant, root }) =>
      Effect.gen(function* () {
        const accounts = yield* SystemAccounts
        const flows = yield* EmailFlows
        expect(yield* accounts.find(tenant)).toBeNull()
        expect(yield* reasonOf(accounts.link(tenant))).toBe('missing')
        const open = (email: string) =>
          accounts.open(tenant, { rootNodeId: root, email, displayName: '林管理员' })
        expect(yield* reasonOf(open('not an address'))).toBe('email-malformed')
        yield* open(' Dean@Law.example ')
        expect(yield* accounts.find(tenant)).toMatchObject({
          displayName: '林管理员',
          email: 'dean@law.example',
          ready: false,
          lastSignInAt: null,
        })

        const first = yield* accounts.link(tenant)
        expect(new URL(first.url).origin).toBe(LAW_URL)
        expect(first.until.getTime() - Date.now()).toBeGreaterThan(71 * 3_600_000)
        // a newer one is the only one that works
        const second = yield* accounts.link(tenant)
        const gone = yield* Effect.result(flows.inspectReset({ token: tokenIn(first.url) }))
        expect(tagOf(gone)).toBe('AUTH_CHALLENGE_INVALID')
        const token = tokenIn(second.url)
        // the page is told by which address they will sign in
        expect(yield* flows.inspectReset({ token })).toEqual({
          first: { email: 'dean@law.example' },
        })
        yield* flows.redeemReset({ token, password: 'quiet river stones' })
        expect(yield* accounts.find(tenant)).toMatchObject({ ready: true })
        const kept = one<{ verified: boolean; hash: string }>(
          yield* runSql(sql`
            select u.email_verified_at is not null as verified, b.credential_hash as hash
              from users u join user_auth_bindings b on b.user_id = u.id`),
        )
        expect(kept).toEqual({ verified: false, hash: 'digest:quiet river stones' })
        // good once, like every other
        const again = yield* Effect.result(flows.redeemReset({ token, password: 'other words' }))
        expect(tagOf(again)).toBe('AUTH_CHALLENGE_INVALID')
      }),
    ))

  it('is also invited by mail, which proves the address, and either link ends the other', () => {
    const mail = memoryMailBackend()
    return over(
      'system-account-mail',
      ({ tenant, root }) =>
        Effect.gen(function* () {
          const accounts = yield* SystemAccounts
          const flows = yield* EmailFlows
          yield* accounts.open(tenant, {
            rootNodeId: root,
            email: 'dean@law.example',
            displayName: 'Lin',
          })
          const handed = yield* accounts.link(tenant)
          expect(yield* accounts.mail(tenant, 'en-US')).toEqual({ to: 'dean@law.example' })
          const sent = yield* Effect.promise(() => tokenFrom(mail, 'dean@law.example'))
          expect(sent.subject).toBe('Set your administrator password')
          expect(sent.url.origin).toBe(LAW_URL)
          // mailing one does not take back what was handed over
          yield* flows.inspectReset({ token: tokenIn(handed.url) })
          yield* flows.redeemReset({ token: sent.token, password: 'quiet river stones' })
          const spent = yield* Effect.result(flows.inspectReset({ token: tokenIn(handed.url) }))
          expect(tagOf(spent)).toBe('AUTH_CHALLENGE_INVALID')
          const { verified } = one<{ verified: boolean }>(
            yield* runSql(sql`select email_verified_at is not null as verified from users`),
          )
          expect(verified).toBe(true)

          // a relay that is down leaves no link behind that nobody was sent
          mail.failWith('unavailable')
          expect(yield* reasonOf(accounts.mail(tenant, 'zh-CN'))).toBe('mail-not-sent')
          const { open } = one<{ open: number }>(
            yield* runSql(
              sql`select count(*)::int as open from user_email_challenges where consumed_at is null`,
            ),
          )
          expect(open).toBe(0)
        }),
      mail,
    )
  })

  it('ends for whoever had it when it is handed to another address', () => {
    const mail = memoryMailBackend()
    return over(
      'system-account-moved',
      ({ tenant, root }) =>
        Effect.gen(function* () {
          const accounts = yield* SystemAccounts
          const flows = yield* EmailFlows
          const { userId } = yield* accounts.open(tenant, {
            rootNodeId: root,
            email: 'old@law.example',
            displayName: 'Lin',
          })
          yield* flows.redeemReset({
            token: tokenIn((yield* accounts.link(tenant)).url),
            password: 'quiet river stones',
          })
          yield* runSql(sql`
            insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
            select ${tenant}, ${userId}, id, repeat('a', 64), now() + interval '1 day'
              from auth_providers`)
          yield* accounts.link(tenant)
          yield* accounts.mail(tenant, 'zh-CN')
          const mailed = yield* Effect.promise(() => tokenFrom(mail, 'old@law.example'))

          yield* accounts.moveTo(tenant, 'New@law.example')
          expect(yield* accounts.find(tenant)).toMatchObject({
            id: userId,
            email: 'new@law.example',
            ready: false,
          })
          const left = one<{ sessions: number; links: number }>(
            yield* runSql(sql`
              select (select count(*)::int from sessions) as sessions,
                     (select count(*)::int from user_email_challenges where consumed_at is null) as links`),
          )
          expect(left).toEqual({ sessions: 0, links: 0 })
          const late = yield* Effect.result(
            flows.redeemReset({ token: mailed.token, password: 'quiet river stones' }),
          )
          expect(tagOf(late)).toBe('AUTH_CHALLENGE_INVALID')
          // and whoever is there now sets one of their own
          yield* flows.redeemReset({
            token: tokenIn((yield* accounts.link(tenant)).url),
            password: 'quiet river stones',
          })
          expect(yield* accounts.find(tenant)).toMatchObject({ ready: true })
        }),
      mail,
    )
  })

  it('leaves an institution untouched until somebody else is there or anybody signed in', () =>
    over('system-account-untouched', ({ tenant, root }) =>
      Effect.gen(function* () {
        const accounts = yield* SystemAccounts
        const { userId } = yield* accounts.open(tenant, {
          rootNodeId: root,
          email: 'dean@law.example',
          displayName: 'Lin',
        })
        expect(yield* accounts.untouched(tenant)).toBe(true)
        const signIn = (outcome: string) =>
          runSql(sql`
            insert into sign_in_events (tenant_id, provider_id, provider_type, provider_code, user_id, outcome)
            select ${tenant}, id, type, code, ${userId}, ${outcome} from auth_providers`)
        yield* signIn('failure')
        expect(yield* accounts.untouched(tenant)).toBe(true)
        yield* signIn('success')
        expect(yield* accounts.untouched(tenant)).toBe(false)
        yield* runSql(sql`delete from sign_in_events`)
        // one who was taken out again was there all the same
        yield* runSql(sql`
          with kind as (
            insert into user_types (tenant_id, code, name, placement_mode)
            values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id)
          insert into users (tenant_id, display_name, user_type_id, enabled, deleted_at)
          select ${tenant}, 'Ada', id, false, now() from kind`)
        expect(yield* accounts.untouched(tenant)).toBe(false)
      }),
    ))
})
