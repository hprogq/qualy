import { Effect, Option, Redacted } from 'effect'
import { sql } from 'kysely'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { CONFIRM_EMAIL_PATH } from '../../constants.ts'
import { db } from '../db.ts'
import { ChallengeInvalid, EmailMissing, MailNotSent } from '../errors.ts'
import { HARD_LIMITS } from '../limiter.ts'
import { mailFor } from '../mail.ts'
import type { EmailBasics } from './basics.ts'
import { redeemChallenge } from './challenges.ts'
import type { EmailDeps } from './deps.ts'
import { personOf } from './people.ts'

// Proving that an address is somebody's own.

export interface Verification {
  readonly requestVerification: (
    principal: Principal,
    locale: SupportedLocale,
  ) => Effect.Effect<{ readonly sent: boolean }, EmailMissing | MailNotSent | TooManyAttempts>
  /**
   * The same link to somebody else's address on file, at an administrator's
   * asking, and worded so. It comes out of the person's own hourly
   * allowance, whoever asks: their inbox gets no more for having more
   * people able to fill it. Nothing is marked proven here - following the
   * link is still the only proof there is.
   *
   * `guard` is the caller's authority over this person's account, owned by
   * whoever owns that question; it is asked inside the tenant lock, on the
   * transaction the link is written on, and an id the caller may not act
   * on is refused before anything about the person is read.
   */
  readonly requestVerificationFor: <E, R>(
    tenantId: string,
    userId: string,
    locale: SupportedLocale,
    guard: Effect.Effect<void, E, R>,
  ) => Effect.Effect<
    { readonly sent: boolean },
    E | EmailMissing | MailNotSent | TooManyAttempts,
    Exclude<R, Orm>
  >
  readonly redeemVerification: (token: string) => Effect.Effect<void, ChallengeInvalid>
}

export const makeVerification = (
  deps: EmailDeps,
  { workspaceOf, throttle, issueChallenge, linkTo, deliver, inLock, unlessIssued }: EmailBasics,
): Verification => {
  const { withDb, tenants } = deps

  return {
    requestVerification: Effect.fn('Auth.email.requestVerification')(function* (principal, locale) {
      const issued = yield* inLock(
        principal.tenantId,
        Effect.gen(function* () {
          const person = yield* personOf(principal.tenantId, principal.userId)
          if (person === undefined || person.email === null) return yield* new EmailMissing()
          if (person.emailVerifiedAt !== null) return undefined
          yield* throttle(principal.tenantId, HARD_LIMITS.mailBySelf, principal.userId)
          return {
            email: person.email,
            challenge: yield* issueChallenge(principal.tenantId, person.id, 'verify', person.email),
          }
        }),
      )
      if (issued === undefined) return { sent: false }
      const link = yield* withDb(
        linkTo(principal.tenantId, CONFIRM_EMAIL_PATH, {
          purpose: 'verify',
          token: Redacted.value(issued.challenge.token),
        }),
      ).pipe(Effect.orDie)
      yield* deliver(
        principal.tenantId,
        issued.challenge.id,
        issued.email,
        mailFor('verify', locale, link, {
          to: issued.email,
          workspace: yield* workspaceOf(principal.tenantId),
        }),
      )
      return { sent: true }
    }),

    requestVerificationFor: (tenantId, userId, locale, guard) =>
      Effect.gen(function* () {
        const issued = yield* inLock(
          tenantId,
          Effect.gen(function* () {
            yield* guard
            const person = yield* personOf(tenantId, userId)
            if (person === undefined || person.email === null) return yield* new EmailMissing()
            if (person.emailVerifiedAt !== null) return undefined
            // the person's own allowance, whoever asks for the link
            yield* throttle(tenantId, HARD_LIMITS.mailBySelf, person.id)
            return {
              email: person.email,
              challenge: yield* issueChallenge(tenantId, person.id, 'verify', person.email),
            }
          }),
        )
        if (issued === undefined) return { sent: false }
        const link = yield* withDb(
          linkTo(tenantId, CONFIRM_EMAIL_PATH, {
            purpose: 'verify',
            token: Redacted.value(issued.challenge.token),
          }),
        ).pipe(Effect.orDie)
        yield* deliver(
          tenantId,
          issued.challenge.id,
          issued.email,
          mailFor('verify-by-administrator', locale, link, {
            to: issued.email,
            workspace: yield* workspaceOf(tenantId),
          }),
        )
        return { sent: true }
      }).pipe(Effect.withSpan('Auth.email.requestVerificationFor')),

    redeemVerification: Effect.fn('Auth.email.redeemVerification')(function* (token) {
      const tenant = yield* tenants.resolve.pipe(Effect.option)
      if (Option.isNone(tenant)) return yield* new ChallengeInvalid()
      const tenantId = tenant.value.id
      yield* unlessIssued(tenantId, token, 'verify')
      yield* inLock(
        tenantId,
        Effect.gen(function* () {
          const taken = yield* redeemChallenge(token, 'verify')
          if (taken === undefined || taken.tenantId !== tenantId)
            return yield* new ChallengeInvalid()
          // proves the address it was sent to, and only while that is still
          // the address on file: a link to a replaced address proves nothing
          const marked = yield* db.query((k) =>
            k
              .updateTable('User')
              .set({ emailVerifiedAt: sql<Date>`now()` })
              .where('tenantId', '=', tenantId)
              .where('id', '=', taken.userId)
              .where('email', '=', taken.targetEmail!)
              .where('deletedAt', 'is', null)
              .returning('id')
              .execute(),
          )
          if (marked.length === 0) return yield* new ChallengeInvalid()
        }),
      )
    }),
  }
}
