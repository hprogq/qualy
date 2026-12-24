import { Deferred, Effect, Fiber, Option } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { RequestContext } from '@qualy/api-kit/request'
import type { CaptchaProvider } from '@qualy/plugin-captcha/server'
import { captchaLayer, captchaLayerWith } from '@qualy/plugin-captcha/testkit'
import { type Orm, transaction, withDatabase } from '@qualy/plugin-database/server'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { smtpBackend } from '@qualy/plugin-mail-smtp/backend'
import { memoryMailBackend } from '@qualy/plugin-mail/testkit'
import { lockTenant } from '../src/server/db.ts'
import { EmailFlows } from '../src/server/email-flows.ts'
import { Iam } from '../src/server/index.ts'
import { HARD_LIMITS, RISK_RULES } from '../src/server/limiter.ts'
import { authClosure } from './support/closure.ts'
import {
  countingDoor,
  MAILPIT,
  mailpitAvailable,
  ok,
  PUBLIC_URL,
  seed,
  stack,
  tagOf,
  tokenFrom,
} from './support/email-accounts.ts'

// A forgotten password: the link asked for, sent, and used once.

describe.runIf(postgresAvailable)('a forgotten password', () => {
  it('is set again through a link to a proven address, once, and signs out everywhere', async () => {
    const db = await createTestContext('email-reset')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const run = <A, E>(effect: Effect.Effect<A, E, EmailFlows | Iam | Orm>) =>
        Effect.runPromiseExit(Effect.provide(effect, stack(db.url, mail.backend)))
      // one scope for the request and the mail it sends after answering
      const answer = ok(
        await run(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            yield* flows.requestReset({ email: ' ADA@school.edu ', locale: 'en-US' })
            // a stranger's and an unproven address answer exactly the same
            yield* flows.requestReset({ email: 'nobody@school.edu', locale: 'en-US' })
            yield* flows.requestReset({ email: 'lin@school.edu', locale: 'zh-CN' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            const kept = yield* runSql<{
              purpose: string
              target_email: string | null
              token_hash: string
            }>(sql`select purpose, target_email, token_hash from user_email_challenges`)
            yield* flows.redeemReset({ token: link.token, password: 'a new password' })
            const again = yield* Effect.result(
              flows.redeemReset({ token: link.token, password: 'another password' }),
            )
            const credential = yield* runSql<{ credential_hash: string }>(
              sql`select credential_hash from user_auth_bindings where user_id = ${f.ada} and revoked_at is null`,
            )
            const sessions = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from sessions where user_id = ${f.ada}`,
            )
            return {
              link,
              kept: kept.rows,
              again,
              credential: credential.rows[0]!,
              sessions: sessions.rows[0]!.count,
            }
          }),
        ),
      )
      expect(answer.link.url.origin + answer.link.url.pathname).toBe(`${PUBLIC_URL}/reset-password`)
      expect(answer.link.subject).toBe('Reset your password')
      // one link, for Ada; only its digest is kept
      expect(answer.kept).toHaveLength(1)
      expect(answer.kept[0]).toMatchObject({ purpose: 'reset', target_email: null })
      expect(answer.kept[0]!.token_hash).not.toBe(answer.link.token)
      expect(mail.outbox.map((message) => message.to)).toEqual(['ada@school.edu'])
      expect(tagOf(answer.again)).toBe('AUTH_CHALLENGE_INVALID')
      expect(answer.credential.credential_hash).toBe('digest:a new password')
      expect(answer.sessions).toBe(0)
    } finally {
      await db.dispose()
    }
  })

  it('is looked at before it is used, and judges a password for its person without taking it', async () => {
    const db = await createTestContext('email-reset-look')
    const mail = memoryMailBackend()
    try {
      await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            yield* runSql(sql`update tenants set name = 'Lighthouse'`)
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            yield* flows.inspectReset({ token: link.token })
            const fine = yield* flows.assessReset({
              token: link.token,
              password: 'quiet river stones',
            })
            // the workspace's own name is the kind of word a password must not carry
            const personal = yield* flows.assessReset({
              token: link.token,
              password: 'lighthouse keeper',
            })
            const refused = yield* Effect.result(
              flows.redeemReset({ token: link.token, password: 'lighthouse keeper' }),
            )
            // looking and judging took nothing: the link still sets the password
            yield* flows.inspectReset({ token: link.token })
            yield* flows.redeemReset({ token: link.token, password: 'quiet river stones' })
            const spent = yield* Effect.result(flows.inspectReset({ token: link.token }))
            const judgedSpent = yield* Effect.result(
              flows.assessReset({ token: link.token, password: 'quiet river stones' }),
            )
            const unknown = yield* Effect.result(flows.inspectReset({ token: 'not-a-token' }))
            return { fine, personal, refused, spent, judgedSpent, unknown }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer.fine).toEqual({ length: true, impersonal: true, unguessable: true })
      expect(answer.personal).toEqual({ length: true, impersonal: false, unguessable: true })
      // the refusal says which check failed, as the form lists them
      expect(answer.refused._tag === 'Failure' && answer.refused.failure).toMatchObject({
        _tag: 'AUTH_BINDING_CREDENTIAL_INVALID',
        checks: { length: true, impersonal: false, unguessable: true },
      })
      expect(tagOf(answer.spent)).toBe('AUTH_CHALLENGE_INVALID')
      expect(tagOf(answer.judgedSpent)).toBe('AUTH_CHALLENGE_INVALID')
      expect(tagOf(answer.unknown)).toBe('AUTH_CHALLENGE_INVALID')
    } finally {
      await db.dispose()
    }
  })

  it('refuses a password the door would not take, and sends one address only so much mail', async () => {
    const db = await createTestContext('email-reset-limits')
    const mail = memoryMailBackend()
    try {
      await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            const short = yield* Effect.result(
              flows.redeemReset({ token: link.token, password: 'short' }),
            )
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const fourth = yield* Effect.result(
              flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' }),
            )
            // the links are written after the answers, so once they have all gone
            yield* Effect.promise(() =>
              vi.waitFor(
                () => {
                  const sent = mail.outbox.filter((message) => message.to === 'ada@school.edu')
                  if (sent.length < 3) throw new Error('not yet')
                },
                { timeout: 3_000 },
              ),
            )
            const open = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from user_email_challenges where consumed_at is null`,
            )
            return { short, fourth, open: open.rows[0]!.count }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(tagOf(answer.short)).toBe('AUTH_BINDING_CREDENTIAL_INVALID')
      // no provider here, so nothing is challenged; the fourth within the
      // hour is refused and sends nothing
      expect(tagOf(answer.fourth)).toBe('TOO_MANY_ATTEMPTS')
      expect(mail.outbox.filter((message) => message.to === 'ada@school.edu')).toHaveLength(3)
      // a newer link does not retire the older: all three still work
      expect(answer.open).toBe(3)
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('reset links', () => {
  it('stay good side by side until one of them sets the password', async () => {
    const db = await createTestContext('email-reset-links')
    const mail = memoryMailBackend()
    try {
      await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const links: string[] = []
            for (let asked = 0; asked < 3; asked += 1) {
              yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
              yield* Effect.promise(() =>
                vi.waitFor(
                  () => {
                    if (mail.outbox.length < asked + 1) throw new Error('not yet')
                  },
                  { timeout: 3_000 },
                ),
              )
              links.push((yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))).token)
            }
            const openBefore = yield* runSql<{ count: number }>(
              sql`select count(*)::int as count from user_email_challenges
                   where purpose = 'reset' and consumed_at is null`,
            )
            // the first one sent, used last of all would have been the old
            // behaviour's casualty; it works
            yield* flows.redeemReset({ token: links[0]!, password: 'a new password' })
            const second = yield* Effect.result(
              flows.redeemReset({ token: links[1]!, password: 'another password' }),
            )
            const third = yield* Effect.result(
              flows.redeemReset({ token: links[2]!, password: 'yet another one' }),
            )
            return { openBefore: openBefore.rows[0]!.count, second, third }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer.openBefore).toBe(3)
      expect(tagOf(answer.second)).toBe('AUTH_CHALLENGE_INVALID')
      expect(tagOf(answer.third)).toBe('AUTH_CHALLENGE_INVALID')
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('a reset link handed password after password', () => {
  it('is judged only so often, and never while another use of it is working one out', async () => {
    const db = await createTestContext('email-reset-redeem-bounded')
    const mail = memoryMailBackend()
    try {
      await seed(db.url)
      const { limit } = HARD_LIMITS.passwordAssessment
      const made = { count: 0 }
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const started = yield* Deferred.make<void>()
            const gate = yield* Deferred.make<void>()
            return yield* Effect.gen(function* () {
              const flows = yield* EmailFlows
              yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
              const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
              // the same link, presented many times at once with a password
              // the door would take: one of them works one out
              const first = yield* flows
                .redeemReset({ token: link.token, password: 'a new password' })
                .pipe(Effect.forkChild)
              yield* Deferred.await(started)
              const meanwhile = yield* Effect.all(
                Array.from({ length: 7 }, () =>
                  Effect.result(
                    flows.redeemReset({ token: link.token, password: 'a new password' }),
                  ).pipe(Effect.map(tagOf)),
                ),
                { concurrency: 'unbounded' },
              ).pipe(Effect.timeoutOption('3 seconds'))
              const whileHeld = made.count
              yield* Deferred.succeed(gate, undefined)
              yield* Fiber.join(first)

              // another link, handed one password after another the door
              // will not take
              mail.outbox.length = 0
              yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
              const second = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
              // what the first link was counted for is not this one's
              yield* runSql(sql`delete from auth_rate_limit_buckets`)
              made.count = 0
              const refusals: (string | undefined)[] = []
              for (let tried = 0; tried <= limit; tried += 1) {
                refusals.push(
                  tagOf(
                    yield* Effect.result(
                      flows.redeemReset({ token: second.token, password: 'short' }),
                    ),
                  ),
                )
              }
              return {
                meanwhile: Option.getOrUndefined(meanwhile),
                whileHeld,
                refusals,
                judged: made.count,
              }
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
      expect(answer.meanwhile).toEqual(Array.from({ length: 7 }, () => 'TOO_MANY_ATTEMPTS'))
      expect(answer.whileHeld).toBe(1)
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

describe.runIf(postgresAvailable)('a link presented while the tenant is busy', () => {
  it('is refused without waiting when nobody issued it, and judges a password before waiting', async () => {
    const db = await createTestContext('email-redeem-unlocked')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            // judged once while it was typed, so the link's counter already
            // stands: a counter's first row names the tenant and waits for
            // its row like any insert that does, which is not what this is about
            yield* flows.assessReset({ token: link.token, password: 'a new password' })
            // somebody else's structural write holds the tenant's row
            const withDb = yield* withDatabase
            const held = yield* Deferred.make<void>()
            const release = yield* Deferred.make<void>()
            const holder = yield* withDb(
              transaction(
                Effect.gen(function* () {
                  yield* lockTenant(f.tenant)
                  yield* Deferred.succeed(held, undefined)
                  yield* Deferred.await(release)
                }),
              ),
            ).pipe(Effect.forkChild)
            yield* Deferred.await(held)
            const refusal = <E>(attempt: Effect.Effect<void, E>) =>
              Effect.result(attempt).pipe(Effect.map(tagOf))
            const meanwhile = yield* Effect.all(
              [
                refusal(flows.redeemVerification('nobody-issued-this')),
                refusal(flows.redeemChange('nobody-issued-this')),
                refusal(
                  flows.redeemReset({ token: 'nobody-issued-this', password: 'a new password' }),
                ),
                // a real link, and a password the door would not take
                refusal(flows.redeemReset({ token: link.token, password: 'short' })),
              ],
              { concurrency: 'unbounded' },
            ).pipe(Effect.timeoutOption('3 seconds'))
            yield* Deferred.succeed(release, undefined)
            yield* Fiber.join(holder)
            // the link is still good once the row is free
            yield* flows.redeemReset({ token: link.token, password: 'a new password' })
            const credential = yield* runSql<{ credential_hash: string }>(
              sql`select credential_hash from user_auth_bindings
                   where user_id = ${f.ada} and revoked_at is null`,
            )
            return {
              meanwhile: Option.getOrUndefined(meanwhile),
              credential: credential.rows[0]!.credential_hash,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({
        meanwhile: [
          'AUTH_CHALLENGE_INVALID',
          'AUTH_CHALLENGE_INVALID',
          'AUTH_CHALLENGE_INVALID',
          'AUTH_BINDING_CREDENTIAL_INVALID',
        ],
        credential: 'digest:a new password',
      })
    } finally {
      await db.dispose()
    }
  })

  it('answers a reset for an address somebody holds as soon as it is counted', async () => {
    const db = await createTestContext('email-reset-held-answered')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            // asked once before, so its counters already stand, as above
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            mail.outbox.length = 0
            const withDb = yield* withDatabase
            const held = yield* Deferred.make<void>()
            const release = yield* Deferred.make<void>()
            const holder = yield* withDb(
              transaction(
                Effect.gen(function* () {
                  yield* lockTenant(f.tenant)
                  yield* Deferred.succeed(held, undefined)
                  yield* Deferred.await(release)
                }),
              ),
            ).pipe(Effect.forkChild)
            yield* Deferred.await(held)
            const asking = yield* flows
              .requestReset({ email: 'ada@school.edu', locale: 'en-US' })
              .pipe(Effect.forkChild)
            // answered while the row is still held: writing Ada's link waits
            // for it, and the answer does not wait for that
            const meanwhile = yield* Fiber.await(asking).pipe(Effect.timeoutOption('3 seconds'))
            const sentMeanwhile = mail.outbox.length
            yield* Deferred.succeed(release, undefined)
            yield* Fiber.join(holder)
            yield* Fiber.join(asking)
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            return {
              answered: Option.isSome(meanwhile),
              sentMeanwhile,
              linked: link.token.length > 0,
            }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({ answered: true, sentMeanwhile: 0, linked: true })
    } finally {
      await db.dispose()
    }
  })

  it('answers a reset for an address nobody holds without waiting for the row', async () => {
    const db = await createTestContext('email-reset-unlocked')
    const mail = memoryMailBackend()
    try {
      const f = await seed(db.url)
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            // asked once before, so its counters already stand: a counter's
            // first row names the tenant and waits for its row like any
            // insert that does, which is not what this is about
            yield* flows.requestReset({ email: 'nobody@school.edu', locale: 'en-US' })
            const withDb = yield* withDatabase
            const held = yield* Deferred.make<void>()
            const release = yield* Deferred.make<void>()
            const holder = yield* withDb(
              transaction(
                Effect.gen(function* () {
                  yield* lockTenant(f.tenant)
                  yield* Deferred.succeed(held, undefined)
                  yield* Deferred.await(release)
                }),
              ),
            ).pipe(Effect.forkChild)
            yield* Deferred.await(held)
            const asking = yield* flows
              .requestReset({ email: 'nobody@school.edu', locale: 'en-US' })
              .pipe(Effect.forkChild)
            // watched rather than timed out: a query waiting on a row lock
            // cannot be interrupted, only let go
            const meanwhile = yield* Fiber.await(asking).pipe(Effect.timeoutOption('3 seconds'))
            yield* Deferred.succeed(release, undefined)
            yield* Fiber.join(holder)
            yield* Fiber.join(asking)
            // somebody who is there is still sent a link once the row is free
            yield* flows.requestReset({ email: 'ada@school.edu', locale: 'en-US' })
            const link = yield* Effect.promise(() => tokenFrom(mail, 'ada@school.edu'))
            return { answered: Option.isSome(meanwhile), linked: link.token.length > 0 }
          }).pipe(Effect.provide(stack(db.url, mail.backend))),
        ),
      )
      expect(answer).toEqual({ answered: true, linked: true })
      expect(mail.outbox.map((message) => message.to)).toEqual(['ada@school.edu'])
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('asking for a reset where a challenge can be asked for', () => {
  // a stand-in provider whose proof is the binding it was issued for
  const fake: CaptchaProvider = {
    code: 'fake',
    issue: (context) => Effect.succeed({ binding: context.bindingHash }),
    verify: (context, response) =>
      Effect.succeed(response === `solved:${context.bindingHash}` ? 'verified' : 'rejected'),
  }
  /** from one address, as the request pipeline would have read it */
  const fromAddress =
    (clientIp: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.provideService(RequestContext, {
          requestId: 'test',
          clientIp,
          userAgent: undefined,
          traceId: undefined,
          sessionId: undefined,
          bindSession: () => Effect.void,
          publicHost: undefined,
          publicOrigin: undefined,
          endpoint: undefined,
          bindEndpoint: () => Effect.void,
        }),
      )

  it('asks from the second request on, takes a proof, and mails an address three times an hour', async () => {
    const db = await createTestContext('email-reset-captcha')
    const mail = memoryMailBackend()
    try {
      await seed(db.url)
      /** one address's run of requests, from its own network address */
      const run = (email: string, clientIp: string) =>
        fromAddress(clientIp)(
          Effect.gen(function* () {
            const flows = yield* EmailFlows
            const ask = (captcha?: { provider: string; response: string }) =>
              Effect.result(
                flows.requestReset({
                  email,
                  locale: 'en-US',
                  ...(captcha === undefined ? {} : { captcha }),
                }),
              )
            const outcome = (result: { _tag: string; failure?: unknown }) => tagOf(result) ?? 'ok'
            const proofFor = (result: { _tag: string; failure?: unknown }) => ({
              provider: 'fake',
              response: `solved:${(result as { failure?: { challenge?: { binding?: string } } }).failure?.challenge?.binding ?? ''}`,
            })
            const outcomes: string[] = []
            // the first in the hour goes unchallenged
            outcomes.push(outcome(yield* ask()))
            // the second is asked for a challenge
            const challenged = yield* ask()
            outcomes.push(outcome(challenged))
            // a wrong proof is asked again, afresh
            outcomes.push(outcome(yield* ask({ provider: 'fake', response: 'solved:nothing' })))
            // the right proof is taken: the second mail
            outcomes.push(outcome(yield* ask(proofFor(challenged))))
            // challenged and met again: the third mail
            outcomes.push(outcome(yield* ask(proofFor(yield* ask()))))
            // and once more - past the challenge, the fourth is refused
            outcomes.push(outcome(yield* ask(proofFor(yield* ask()))))
            return outcomes
          }),
        )
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.all({
            ada: run('ada@school.edu', '203.0.113.8'),
            nobody: run('nobody@school.edu', '203.0.113.9'),
          }).pipe(Effect.provide(stack(db.url, mail.backend, captchaLayerWith(fake)))),
        ),
      )
      // somebody and nobody meet the same answers, in the same order
      expect(answer.ada).toEqual(answer.nobody)
      expect(answer.ada).toEqual([
        'ok',
        'CAPTCHA_REQUIRED',
        'CAPTCHA_REQUIRED',
        'ok',
        'ok',
        'TOO_MANY_ATTEMPTS',
      ])
      await vi.waitFor(() => {
        expect(mail.outbox.filter((message) => message.to === 'ada@school.edu')).toHaveLength(3)
      })
      expect(mail.outbox.filter((message) => message.to === 'nobody@school.edu')).toHaveLength(0)
    } finally {
      await db.dispose()
    }
  })

  it('counts requests from one IPv6 /64 as from one place, whichever of its addresses they use', async () => {
    const db = await createTestContext('email-reset-network')
    const mail = memoryMailBackend()
    try {
      await seed(db.url)
      const { challengeAfter } = RISK_RULES.resetByAddressRisk
      /** a request for an address nobody asked about yet, from this one */
      const ask = (clientIp: string, index: number) =>
        fromAddress(clientIp)(
          Effect.flatMap(EmailFlows, (flows) =>
            Effect.result(flows.requestReset({ email: `walk-${index}@x.edu`, locale: 'en-US' })),
          ),
        ).pipe(Effect.map((result) => tagOf(result) ?? 'ok'))
      const answer = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const walked: string[] = []
            for (let index = 1; index <= challengeAfter + 1; index += 1) {
              walked.push(yield* ask(`2001:db8:5:6::${index.toString(16)}`, index))
            }
            const neighbour = yield* ask('2001:db8:5:7::1', 99)
            return { walked, neighbour }
          }).pipe(Effect.provide(stack(db.url, mail.backend, captchaLayerWith(fake)))),
        ),
      )
      expect(answer).toEqual({
        walked: [...Array.from({ length: challengeAfter }, () => 'ok'), 'CAPTCHA_REQUIRED'],
        neighbour: 'ok',
      })
    } finally {
      await db.dispose()
    }
  })
})
if (!mailpitAvailable && process.env['QUALY_REQUIRE_MAILPIT_TESTS'] === '1') {
  throw new Error(`the reset-by-mail suite is required but Mailpit is unreachable at ${MAILPIT}`)
}

describe.runIf(postgresAvailable && mailpitAvailable)(
  'a forgotten password, through a real relay',
  () => {
    it('arrives at the address, and its link sets the password', async () => {
      const db = await createTestContext('email-reset-smtp')
      const relay = smtpBackend({
        host: '127.0.0.1',
        port: Number(process.env['QUALY_TEST_MAILPIT_SMTP_PORT'] ?? '1025'),
        tls: 'none',
        auth: undefined,
      })
      try {
        const f = await seed(db.url)
        // an address of this run's own, so the inbox holds nothing else for it
        const address = `ada-${Date.now().toString(36)}@school.edu`
        await Effect.runPromise(
          runSql(sql`update users set email = ${address} where id = ${f.ada}`).pipe(
            Effect.provide(databaseFor(db.url, { migrations: 'off', entities: authClosure })),
          ),
        )
        const answer = ok(
          await Effect.runPromiseExit(
            Effect.gen(function* () {
              const flows = yield* EmailFlows
              yield* flows.requestReset({ email: address, locale: 'zh-CN' })
              const message = yield* Effect.promise(() =>
                vi.waitFor(
                  async () => {
                    const search = (await (
                      await fetch(
                        `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`,
                      )
                    ).json()) as { messages: { ID: string }[] }
                    const first = search.messages[0]
                    if (first === undefined) throw new Error('nothing arrived yet')
                    return (await (
                      await fetch(`${MAILPIT}/api/v1/message/${first.ID}`)
                    ).json()) as {
                      Subject: string
                      Text: string
                    }
                  },
                  { timeout: 5_000, interval: 100 },
                ),
              )
              const link = new URL(/https:\/\/\S+/.exec(message.Text)![0])
              yield* flows.redeemReset({
                token: new URLSearchParams(link.hash.slice(1)).get('token')!,
                password: 'set through the relay',
              })
              const credential = yield* runSql<{ credential_hash: string }>(
                sql`select credential_hash from user_auth_bindings where user_id = ${f.ada} and revoked_at is null`,
              )
              return { subject: message.Subject, credential: credential.rows[0]!.credential_hash }
            }).pipe(Effect.provide(stack(db.url, relay.backend))),
          ),
        )
        expect(answer.subject).toBe('重置您的密码')
        expect(answer.credential).toBe('digest:set through the relay')
      } finally {
        relay.close()
        await db.dispose()
      }
    })
  },
)
