import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionCookieName } from '@qualy/auth-contract/session'
import { hashPassword } from '@qualy/plugin-auth-local/password'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { SEEDED_EMAILS } from './support/sign-in-seed.ts'
import { SIGN_IN_PASSWORD, startSignInServer, type SignInServer } from './support/sign-in-server.ts'

// A password an administrator set for one sign-in, over a real server: it
// opens no session, whoever has it, and is exchanged at the door for the
// person's own, which does.

const OWN = 'quiet river stones at dusk'
const email = SEEDED_EMAILS.ada

let server: SignInServer
/** the digest every case begins with */
let set: string

const rowsOf = <T>(statement: Parameters<typeof runSql>[0]) =>
  Effect.runPromise(
    runSql(statement).pipe(
      Effect.map((found) => (found as unknown as { rows: T[] }).rows),
      Effect.provide(server.probeInfra()),
    ),
  )

beforeAll(async () => {
  if (!postgresAvailable) return
  server = await startSignInServer({
    name: 'temporary-password',
    port: 3228,
    captcha: captchaLayer,
  })
  set = await hashPassword(SIGN_IN_PASSWORD)
}, 120_000)

afterAll(async () => {
  if (postgresAvailable) await server.close()
})

/** as the administrator left it, with nothing counted or recorded yet */
beforeEach(async () => {
  if (!postgresAvailable) return
  await rowsOf(sql`delete from auth_rate_limit_buckets`)
  await rowsOf(sql`delete from sign_in_events`)
  await rowsOf(sql`delete from sessions`)
  await rowsOf(sql`update users set enabled = true where email = ${email}`)
  await rowsOf(sql`
    update user_auth_bindings set credential_hash = ${set}, credential_temporary = true
     where user_id = (select id from users where email = ${email})`)
})

afterEach(() => vi.useRealTimers())

const post = async (path: string, body: unknown) => {
  const response = await fetch(`${server.base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return {
    status: response.status,
    cookie: response.headers.get('set-cookie'),
    body: (await response.json()) as {
      _tag?: string
      ticket?: string
      checks?: Record<string, boolean>
    },
  }
}
const signIn = (password: string) => post('/auth/local/password/login', { email, password })
const renew = (ticket: string, secret: string) =>
  post('/auth/credential-renewals', { ticket, secret })
const ticketOf = async () => (await signIn(SIGN_IN_PASSWORD)).body.ticket!

const standing = async () =>
  (
    await rowsOf<{ temporary: boolean; same: boolean }>(sql`
      select b.credential_temporary as temporary, b.credential_hash = ${set} as same
        from user_auth_bindings b join users u on u.id = b.user_id where u.email = ${email}`)
  )[0]!
const recorded = async () =>
  (
    await rowsOf<{ outcome: string; reason: string | null }>(
      sql`select outcome, reason_code as reason from sign_in_events order by occurred_at, id`,
    )
  ).map(({ outcome, reason }) => (reason === null ? outcome : `${outcome} ${reason}`))

describe.runIf(postgresAvailable)('a password set for one sign-in', () => {
  it('opens no session, and is told apart only from the right one', async () => {
    const right = await signIn(SIGN_IN_PASSWORD)
    expect(right.status).toBe(403)
    expect(right.body._tag).toBe('AUTH_CREDENTIAL_RENEWAL_REQUIRED')
    expect(right.body.ticket).toBeTypeOf('string')
    expect(right.cookie).toBeNull()
    expect(await rowsOf(sql`select id from sessions`)).toHaveLength(0)
    // nobody has come in yet, and nothing went wrong either
    expect(await recorded()).toEqual([])
    const wrong = await signIn('not the password at all')
    expect(wrong).toMatchObject({ status: 401, body: { _tag: 'INVALID_CREDENTIALS' } })
  })

  it('gives way to one of their own, which signs them in and is theirs from then on', async () => {
    const ticket = await ticketOf()
    const judged = await post('/auth/credential-renewals/assessments', {
      ticket,
      // the workspace is called Default
      secret: 'my Default words of choice',
    })
    expect(judged).toMatchObject({ status: 200, body: { checks: { impersonal: false } } })
    const refused = await renew(ticket, 'short')
    expect(refused).toMatchObject({
      status: 422,
      body: { _tag: 'AUTH_BINDING_CREDENTIAL_INVALID', checks: { length: false } },
    })
    // whoever set it knows it
    const same = await renew(ticket, SIGN_IN_PASSWORD)
    expect(same).toMatchObject({ status: 422, body: { _tag: 'AUTH_CREDENTIAL_UNCHANGED' } })
    expect(await standing()).toEqual({ temporary: true, same: true })

    const done = await renew(ticket, OWN)
    expect(done).toMatchObject({ status: 200, body: { ok: true } })
    expect(done.cookie).toContain(`${sessionCookieName}=`)
    const session = await fetch(`${server.base}/auth/session`, {
      headers: { cookie: done.cookie!.split(';')[0]! },
    })
    expect(session.status).toBe(200)
    expect(await standing()).toEqual({ temporary: false, same: false })
    expect(await recorded()).toEqual(['success'])
    expect(
      await rowsOf(sql`
        select 1 from audit_events e join users u on u.id = e.target_id::uuid and u.id = e.actor_user_id
         where e.action_code = 'auth.binding.write' and u.email = ${email}`),
    ).toHaveLength(1)

    // spent with the password it was for, which is nobody's now
    expect((await renew(ticket, 'another one of my own')).body._tag).toBe('AUTH_FLOW_REJECTED')
    expect((await signIn(SIGN_IN_PASSWORD)).status).toBe(401)
    expect((await signIn(OWN)).status).toBe(200)
  })

  it('is worth nothing once another was set, after its time, or made up', async () => {
    const first = await ticketOf()
    const other = await hashPassword('set again by somebody else')
    await rowsOf(sql`
      update user_auth_bindings set credential_hash = ${other}
       where user_id = (select id from users where email = ${email})`)
    expect((await renew(first, OWN)).body._tag).toBe('AUTH_FLOW_REJECTED')
    await rowsOf(sql`
      update user_auth_bindings set credential_hash = ${set}
       where user_id = (select id from users where email = ${email})`)

    const second = await ticketOf()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 })
    expect((await renew(second, OWN)).body._tag).toBe('AUTH_FLOW_REJECTED')
    vi.useRealTimers()

    expect(await renew('nothing that was ever sealed', OWN)).toMatchObject({
      status: 400,
      body: { _tag: 'AUTH_FLOW_REJECTED' },
    })
    expect(await standing()).toEqual({ temporary: true, same: true })
  })

  it('says of an account that may not come in what a wrong password would', async () => {
    const ticket = await ticketOf()
    await rowsOf(sql`update users set enabled = false where email = ${email}`)
    expect(await signIn(SIGN_IN_PASSWORD)).toMatchObject({
      status: 401,
      body: { _tag: 'INVALID_CREDENTIALS' },
    })
    expect(await recorded()).toEqual(['failure user-disabled'])
    // nor does a ticket from before
    expect((await renew(ticket, OWN)).body._tag).toBe('AUTH_FLOW_REJECTED')
    expect(await standing()).toEqual({ temporary: true, same: true })
  })
})
