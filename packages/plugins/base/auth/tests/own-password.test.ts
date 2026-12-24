import { Deferred, Effect, Fiber } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { registerLoginDriver } from '@qualy/auth-contract/login'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { memoryMailBackend } from '@qualy/plugin-mail/testkit'
import { EmailFlows } from '../src/server/email-flows.ts'
import { Iam } from '../src/server/index.ts'
import { HARD_LIMITS } from '../src/server/limiter.ts'
import {
  countingDoor,
  freshSession,
  localBinding,
  localDriver,
  type Mailbox,
  MAILPIT,
  mailpitAvailable,
  ok,
  one,
  PUBLIC_URL,
  seed,
  stack,
  tagOf,
  tokenFrom,
} from './support/email-accounts.ts'

// One’s own password: the first one, another one, and showing it is still you.

describe.runIf(postgresAvailable)('one’s own password', () => {
  it('is changed with the current one, and ends every other session', async () => {
    const db = await createTestContext('email-self-password')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ada = f.as(f.ada, f.adaHere)
            yield* runSql(sql`update tenants set name = 'Lighthouse'`)
            const judged = yield* flows.assessPassword(ada, { password: 'lighthouse keeper' })
            const wrong = yield* Effect.result(
              flows.setPassword(ada, { currentPassword: 'not it', newPassword: 'fresh password' }),
            )
            const none = yield* Effect.result(
              flows.setPassword(ada, { newPassword: 'fresh password' }),
            )
            yield* flows.setPassword(ada, {
              currentPassword: 'ada-password',
              newPassword: 'fresh password',
            })
            const sessions = yield* runSql<{ id: string }>(
              sql`select id from sessions where user_id = ${f.ada}`,
            )
            // Lin has no password, and an address nobody proved
            const lin = f.as(f.lin, f.linHere)
            const unproven = yield* Effect.result(
              flows.setPassword(lin, { newPassword: 'lin password' }),
            )
            yield* runSql(sql`update users set email_verified_at = now() where id = ${f.lin}`)
            yield* flows.setPassword(lin, { newPassword: 'lin password' })
            const credential = yield* runSql<{ user_id: string; credential_hash: string }>(
              sql`select user_id, credential_hash from user_auth_bindings where revoked_at is null order by user_id`,
            )
            return {
              judged,
              wrong,
              none,
              sessions: sessions.rows.map((row) => row.id),
              unproven,
              credential: credential.rows,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      // judged against the reader's own workspace, while it is typed
      expect(answer.judged).toEqual({ length: true, impersonal: false, unguessable: true })
      expect(tagOf(answer.wrong)).toBe('AUTH_PASSWORD_INCORRECT')
      expect(tagOf(answer.none)).toBe('AUTH_PASSWORD_INCORRECT')
      expect(answer.sessions).toEqual([f.adaHere])
      expect(tagOf(answer.unproven)).toBe('AUTH_EMAIL_UNVERIFIED')
      expect(answer.credential).toEqual(
        expect.arrayContaining([
          { user_id: f.ada, credential_hash: 'digest:fresh password' },
          { user_id: f.lin, credential_hash: 'digest:lin password' },
        ]),
      )
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)(
  'a password proof that changes while its digest is prepared',
  () => {
    it.each([
      ['password', 'AUTH_PASSWORD_INCORRECT'],
      ['session', 'AUTH_REAUTHENTICATION_REQUIRED'],
      ['binding', 'AUTH_REAUTHENTICATION_REQUIRED'],
      ['audience', 'AUTH_PASSWORD_UNAVAILABLE'],
      ['user', 'USER_NOT_FOUND'],
      ['reauthentication', 'AUTH_REAUTHENTICATION_REQUIRED'],
    ] as const)('refuses the waiting write after a change to %s', async (change, refusal) => {
      const db = await createTestContext(`email-password-proof-${change}`)
      const mail = memoryMailBackend()
      try {
        const f = await seed(db.url)
        const answer = ok(
          await Effect.runPromiseExit(
            Effect.gen(function* () {
              const started = yield* Deferred.make<void>()
              const gate = yield* Deferred.make<void>()
              const door = registerLoginDriver({
                ...localDriver,
                binding: {
                  ...localBinding,
                  prepare: (input) =>
                    Effect.gen(function* () {
                      const prepared = yield* localBinding.prepare(input)
                      if (input.secret === 'pending password') {
                        yield* Deferred.succeed(started, undefined)
                        yield* Deferred.await(gate)
                      }
                      return prepared
                    }),
                },
              })
              return yield* Effect.gen(function* () {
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
                const first = change === 'reauthentication'
                const userId = first ? f.lin : f.ada
                const sessionId = first ? f.linHere : f.adaHere
                if (first) {
                  yield* runSql(
                    sql`update users set email_verified_at = now() where id = ${userId}`,
                  )
                }
                const waiting = yield* flows
                  .setPassword(f.as(userId, sessionId), {
                    ...(first ? {} : { currentPassword: 'ada-password' }),
                    newPassword: 'pending password',
                  })
                  .pipe(Effect.result, Effect.forkChild)
                yield* Deferred.await(started)
                switch (change) {
                  case 'password':
                    yield* flows.setPassword(f.as(f.ada, f.adaHere), {
                      currentPassword: 'ada-password',
                      newPassword: 'newer password',
                    })
                    break
                  case 'session':
                    yield* iam.selfSecurity.endSession(f.as(f.ada, f.adaElsewhere), f.adaHere)
                    break
                  case 'binding':
                    yield* iam.users.revokeBinding(f.tenant, f.ada, f.local, admin)
                    break
                  case 'audience': {
                    const type = one<{ user_type_id: string }>(
                      yield* runSql(sql`select user_type_id from users where id = ${f.admin}`),
                    ).user_type_id
                    yield* iam.providers.setAudience(
                      f.tenant,
                      f.local,
                      { mode: 'allow-list', userTypeIds: [type] },
                      1,
                      admin,
                    )
                    break
                  }
                  case 'user':
                    yield* iam.users.setStatus(
                      f.tenant,
                      f.ada,
                      { status: 'disabled', expectedVersion: 1 },
                      admin,
                    )
                    break
                  case 'reauthentication':
                    yield* runSql(sql`
                    update session_auth_grants set expires_at = now() - interval '1 second'
                    where session_id = ${sessionId}`)
                    break
                }
                yield* Deferred.succeed(gate, undefined)
                const result = yield* Fiber.join(waiting)
                const bindings = yield* runSql<{ credential_hash: string }>(sql`
                select credential_hash from user_auth_bindings
                where user_id = ${userId} and revoked_at is null`)
                return {
                  refusal: tagOf(result),
                  hashes: bindings.rows.map((row) => row.credential_hash),
                }
              }).pipe(
                Effect.provide(stack(db.url, mail.backend, captchaLayer, [], PUBLIC_URL, door)),
              )
            }),
          ),
        )
        expect(answer.refusal).toBe(refusal)
        expect(answer.hashes).not.toContain('digest:pending password')
        if (change === 'password') expect(answer.hashes).toEqual(['digest:newer password'])
      } finally {
        await db.dispose()
      }
    })
  },
)

describe.runIf(postgresAvailable)('one’s first password', () => {
  it('is judged only as often as a try at a current one would be', async () => {
    const db = await createTestContext('email-self-first-password-throttle')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const { limit } = HARD_LIMITS.passwordBySelf
      const made = { count: 0 }
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const started = yield* Deferred.make<void>()
            const gate = yield* Deferred.make<void>()
            yield* Deferred.succeed(gate, undefined)
            return yield* Effect.gen(function* () {
              const flows = yield* EmailFlows
              // Lin has no password, and a proven address
              yield* runSql(sql`update users set email_verified_at = now() where id = ${f.lin}`)
              const lin = f.as(f.lin, f.linHere)
              const refusals: (string | undefined)[] = []
              for (let tried = 0; tried <= limit; tried += 1) {
                refusals.push(
                  tagOf(yield* Effect.result(flows.setPassword(lin, { newPassword: 'short' }))),
                )
              }
              return { refusals, judged: made.count }
            }).pipe(
              Effect.provide(
                stack(
                  db.url,
                  mail.backend,
                  captchaLayer,
                  [],
                  PUBLIC_URL,
                  countingDoor(made, started, gate),
                ),
              ),
            )
          }),
        ),
      )
      expect(answer.refusals).toEqual([
        ...Array.from({ length: limit }, () => 'AUTH_BINDING_CREDENTIAL_INVALID'),
        'TOO_MANY_ATTEMPTS',
      ])
      expect(answer.judged).toBe(limit)
    } finally {
      await db.dispose()
    }
  })
})

/** the code last mailed to an address */
const codeFrom = async (mail: Mailbox, to: string) => {
  const sent = await vi.waitFor(
    () => {
      const found = mail.outbox.filter((message) => message.to === to).at(-1)
      if (found === undefined) throw new Error(`nothing sent to ${to} yet`)
      return found
    },
    { timeout: 3_000 },
  )
  const code = /\b(\d{6})\b/.exec(sent.text)?.[1]
  if (code === undefined) throw new Error(`no code in ${sent.text}`)
  return { code, subject: sent.subject, html: sent.html ?? '' }
}

/** a code of the same length that is not this one */
const otherThan = (code: string) => `${code.slice(0, -1)}${String((Number(code.at(-1)) + 1) % 10)}`

describe.runIf(postgresAvailable)('showing it is you again', () => {
  it('is shown from two tabs at once, or pressed twice, without either failing', async () => {
    const db = await createTestContext('email-reauth-concurrent')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const fresh = f.as(f.ada, yield* freshSession(f.tenant, f.ada, f.local))
            const shown = yield* Effect.forEach(
              Array.from({ length: 6 }, (_, index) => index),
              () =>
                Effect.result(
                  flows.reauthenticate(fresh, { method: 'password', password: 'ada-password' }),
                ).pipe(Effect.map((result) => result._tag)),
              { concurrency: 'unbounded' },
            )
            const kept = yield* runSql<{ count: number }>(sql`
              select count(*)::int as count from session_auth_grants
               where session_id = ${fresh.sessionId} and kind = 'qualy:reauthenticated'`)
            return { shown, kept: kept.rows[0]!.count }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({ shown: Array.from({ length: 6 }, () => 'Success'), kept: 1 })
    } finally {
      await db.dispose()
    }
  })

  it('is asked of a session before it moves the address, and shown with the password', async () => {
    const db = await createTestContext('email-reauth-password')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            const fresh = f.as(f.ada, yield* freshSession(f.tenant, f.ada, f.local))
            const asked = tagOf(
              yield* Effect.result(
                flows.requestChange(fresh, { newEmail: 'ada.new@school.edu', locale: 'en-US' }),
              ),
            )
            const before = yield* iam.self.reauthentication(fresh)
            // somebody with a password shows it with the password, and only so
            const byCode = tagOf(
              yield* Effect.result(flows.reauthenticate(fresh, { method: 'code', code: '123456' })),
            )
            const noCode = tagOf(
              yield* Effect.result(flows.sendReauthenticationCode(fresh, 'en-US')),
            )
            const wrong = tagOf(
              yield* Effect.result(
                flows.reauthenticate(fresh, { method: 'password', password: 'not it' }),
              ),
            )
            const shown = yield* flows.reauthenticate(fresh, {
              method: 'password',
              password: 'ada-password',
            })
            const after = yield* iam.self.reauthentication(fresh)
            yield* flows.requestChange(fresh, { newEmail: 'ada.new@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada.new@school.edu'))
            // a while later it no longer counts
            yield* runSql(sql`
              update session_auth_grants set expires_at = now() - interval '1 second'
               where session_id = ${fresh.sessionId}`)
            const lapsed = tagOf(
              yield* Effect.result(
                flows.requestChange(fresh, { newEmail: 'ada.other@school.edu', locale: 'en-US' }),
              ),
            )
            return {
              asked,
              before: before.method,
              beforeUntil: before.until,
              byCode,
              noCode,
              wrong,
              shown: shown.until !== undefined,
              afterUntil: after.until !== null,
              linked: link.token.length > 0,
              lapsed,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        asked: 'AUTH_REAUTHENTICATION_REQUIRED',
        before: 'password',
        beforeUntil: null,
        byCode: 'AUTH_REAUTHENTICATION_METHOD_UNAVAILABLE',
        noCode: 'AUTH_REAUTHENTICATION_METHOD_UNAVAILABLE',
        wrong: 'AUTH_PASSWORD_INCORRECT',
        shown: true,
        afterUntil: true,
        linked: true,
        lapsed: 'AUTH_REAUTHENTICATION_REQUIRED',
      })
      // nothing went out while the session had not shown it
      expect(mail.outbox.map((message) => message.to)).toEqual(['ada.new@school.edu'])
    } finally {
      await db.dispose()
    }
  })

  it('is shown with a code to a proven address, in the session that asked, by somebody with no password', async () => {
    const db = await createTestContext('email-reauth-code')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const iam = yield* Iam
            // Lin has no password; her address is proven now
            yield* runSql(sql`update users set email_verified_at = now() where id = ${f.lin}`)
            const fresh = f.as(f.lin, yield* freshSession(f.tenant, f.lin, f.local))
            const other = f.as(f.lin, yield* freshSession(f.tenant, f.lin, f.local))
            const first = tagOf(
              yield* Effect.result(flows.setPassword(fresh, { newPassword: 'lin password' })),
            )
            const method = (yield* iam.self.reauthentication(fresh)).method
            const byPassword = tagOf(
              yield* Effect.result(
                flows.reauthenticate(fresh, { method: 'password', password: 'anything' }),
              ),
            )
            yield* flows.sendReauthenticationCode(fresh, 'zh-CN')
            const sent = yield* Effect.promise(() => codeFrom(mail, 'lin@school.edu'))
            const wrong = tagOf(
              yield* Effect.result(
                flows.reauthenticate(fresh, { method: 'code', code: otherThan(sent.code) }),
              ),
            )
            // the code is this session's to type back, and no other's
            const elsewhere = tagOf(
              yield* Effect.result(
                flows.reauthenticate(other, { method: 'code', code: sent.code }),
              ),
            )
            yield* flows.reauthenticate(fresh, { method: 'code', code: ` ${sent.code} ` })
            const again = tagOf(
              yield* Effect.result(
                flows.reauthenticate(fresh, { method: 'code', code: sent.code }),
              ),
            )
            yield* flows.setPassword(fresh, { newPassword: 'lin password' })
            const credential = yield* runSql<{ credential_hash: string }>(
              sql`select credential_hash from user_auth_bindings
                   where user_id = ${f.lin} and revoked_at is null`,
            )
            return {
              first,
              method,
              byPassword,
              subject: sent.subject,
              wrong,
              elsewhere,
              again,
              credential: credential.rows[0]?.credential_hash,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        first: 'AUTH_REAUTHENTICATION_REQUIRED',
        method: 'email',
        byPassword: 'AUTH_REAUTHENTICATION_METHOD_UNAVAILABLE',
        subject: '您的身份验证码',
        wrong: 'AUTH_REAUTHENTICATION_CODE_INVALID',
        elsewhere: 'AUTH_REAUTHENTICATION_CODE_INVALID',
        // spent by the try that took it
        again: 'AUTH_REAUTHENTICATION_CODE_INVALID',
        credential: 'digest:lin password',
      })
    } finally {
      await db.dispose()
    }
  })

  it('takes only so many tries at a code', async () => {
    const db = await createTestContext('email-reauth-code-tries')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const { limit } = HARD_LIMITS.reauthenticationCodeBySelf
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            yield* runSql(sql`update users set email_verified_at = now() where id = ${f.lin}`)
            const fresh = f.as(f.lin, yield* freshSession(f.tenant, f.lin, f.local))
            yield* flows.sendReauthenticationCode(fresh, 'en-US')
            const sent = yield* Effect.promise(() => codeFrom(mail, 'lin@school.edu'))
            const tries: (string | undefined)[] = []
            for (let tried = 0; tried < limit; tried += 1) {
              tries.push(
                tagOf(
                  yield* Effect.result(
                    flows.reauthenticate(fresh, { method: 'code', code: otherThan(sent.code) }),
                  ),
                ),
              )
            }
            // the right one, once the tries are used up, is not looked at
            const right = tagOf(
              yield* Effect.result(
                flows.reauthenticate(fresh, { method: 'code', code: sent.code }),
              ),
            )
            return { tries, right }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        tries: Array.from({ length: limit }, () => 'AUTH_REAUTHENTICATION_CODE_INVALID'),
        right: 'TOO_MANY_ATTEMPTS',
      })
    } finally {
      await db.dispose()
    }
  })

  it('takes back a code that could not be mailed, and says so', async () => {
    const db = await createTestContext('email-reauth-code-not-sent')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      mail.failWith('unavailable')
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            yield* runSql(sql`update users set email_verified_at = now() where id = ${f.lin}`)
            const fresh = f.as(f.lin, yield* freshSession(f.tenant, f.lin, f.local))
            const refused = tagOf(
              yield* Effect.result(flows.sendReauthenticationCode(fresh, 'en-US')),
            )
            const kept = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from session_auth_grants
                   where session_id = ${fresh.sessionId}`,
            )
            return { refused, kept: kept.rows[0]!.count }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({ refused: 'AUTH_MAIL_NOT_SENT', kept: 0 })
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('a password judged while it is typed', () => {
  it('is judged only so often for one person, and for one reset link', async () => {
    const db = await createTestContext('email-assess-throttle')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const { limit } = HARD_LIMITS.passwordAssessment
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ada = f.as(f.ada, f.adaHere)
            for (let typed = 0; typed < limit; typed += 1) {
              yield* flows.assessPassword(ada, { password: `candidate ${typed}` })
            }
            const self = yield* Effect.result(flows.assessPassword(ada, { password: 'one more' }))
            // somebody else typing is not held up by it
            const other = yield* Effect.result(
              flows.assessPassword(f.as(f.lin, f.linHere), { password: 'one more' }),
            )
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            for (let typed = 0; typed < limit; typed += 1) {
              yield* flows.assessReset({ token: link.token, password: `candidate ${typed}` })
            }
            const reset = yield* Effect.result(
              flows.assessReset({ token: link.token, password: 'one more' }),
            )
            return { self: tagOf(self), other: tagOf(other), reset: tagOf(reset) }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        self: 'TOO_MANY_ATTEMPTS',
        other: undefined,
        reset: 'TOO_MANY_ATTEMPTS',
      })
    } finally {
      await db.dispose()
    }
  })
})
if (!mailpitAvailable && process.env['QUALY_REQUIRE_MAILPIT_TESTS'] === '1') {
  throw new Error(`the reset-by-mail suite is required but Mailpit is unreachable at ${MAILPIT}`)
}

describe.runIf(postgresAvailable)('a shared demo account', () => {
  it('keeps its password and address whoever asks, and is never sent a reset', async () => {
    const db = await createTestContext('email-demo-account')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const demo = [{ email: 'ada@school.edu', password: 'ada-password', label: '学生' }]
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ada = f.as(f.ada, f.adaHere)
            const password = yield* Effect.result(
              flows.setPassword(ada, {
                currentPassword: 'ada-password',
                newPassword: 'taken over',
              }),
            )
            const address = yield* Effect.result(
              flows.requestChange(ada, { newEmail: 'someone.else@school.edu', locale: 'en-US' }),
            )
            // answered like any other address, and nothing goes out
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const challenges = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from user_email_challenges`,
            )
            return { password, address, challenges: challenges.rows[0]!.count }
          }).pipe(Effect.provide(stack(db.url, mail.backend, captchaLayer, demo))),
        ),
      )
      expect(tagOf(answer.password)).toBe('AUTH_DEMO_ACCOUNT_LOCKED')
      expect(tagOf(answer.address)).toBe('AUTH_DEMO_ACCOUNT_LOCKED')
      expect(answer.challenges).toBe(0)
      expect(mail.outbox).toHaveLength(0)
    } finally {
      await db.dispose()
    }
  })
})
