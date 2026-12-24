import { Effect, Option, Redacted } from 'effect'
import { sql } from 'kysely'
import type { SecretChecks } from '@qualy/auth-contract/login'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import { ReauthenticationRequired } from '@qualy/auth-contract/sign-in-failure'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { SHARED_DEVICE_IDLE_SECONDS } from '../auth-config.ts'
import { db } from '../db.ts'
import {
  AuthBindingCredentialInvalid,
  DemoAccountLocked,
  EmailUnverified,
  MailNotSent,
  PasswordIncorrect,
  PasswordUnavailable,
  ReauthenticationCodeInvalid,
  ReauthenticationMethodUnavailable,
  UserNotFound,
} from '../errors.ts'
import { HARD_LIMITS } from '../limiter.ts'
import { noticeFor } from '../mail.ts'
import { requireReauthenticated } from '../reauthentication.ts'
import { secretSubjectOf } from '../secret-subject.ts'
import type { EmailBasics } from './basics.ts'
import type { EmailDeps } from './deps.ts'
import { credentialOf, personOf, tenantSlug } from './people.ts'

// Somebody's own password, and showing it is them before it matters.

export interface OwnPassword {
  /** the checks a new password of the reader's own is held to, while it is typed */
  readonly assessPassword: (
    principal: Principal,
    input: { readonly password: string },
  ) => Effect.Effect<SecretChecks, PasswordUnavailable | UserNotFound | TooManyAttempts>
  readonly setPassword: (
    principal: Principal,
    input: { readonly currentPassword?: string; readonly newPassword: string },
  ) => Effect.Effect<
    void,
    | PasswordIncorrect
    | EmailUnverified
    | PasswordUnavailable
    | AuthBindingCredentialInvalid
    | TooManyAttempts
    | UserNotFound
    | DemoAccountLocked
    | ReauthenticationRequired
  >
  /**
   * The session in hand shows it is its owner's: with the password when
   * the account has one, or else with the code last mailed to it. Answers
   * until when it stands so.
   */
  readonly reauthenticate: (
    principal: Principal,
    proof:
      | { readonly method: 'password'; readonly password: string }
      | { readonly method: 'code'; readonly code: string },
  ) => Effect.Effect<
    { readonly until: Date | string },
    | UserNotFound
    | PasswordIncorrect
    | ReauthenticationCodeInvalid
    | ReauthenticationMethodUnavailable
    | ReauthenticationRequired
    | TooManyAttempts
  >
  /** a code to show it is them, mailed to the address they proved, for an account with no password */
  readonly sendReauthenticationCode: (
    principal: Principal,
    locale: SupportedLocale,
  ) => Effect.Effect<
    void,
    UserNotFound | ReauthenticationMethodUnavailable | MailNotSent | TooManyAttempts
  >
}

export const makeOwnPassword = (
  deps: EmailDeps,
  { workspaceOf, throttle, passwordDoor, ownProofOf, writeCredential, inLock }: EmailBasics,
): OwnPassword => {
  const { withDb, guardDemo, config, mailer, origins, reauthentication } = deps

  return {
    assessPassword: Effect.fn('Auth.email.assessPassword')(function* (principal, input) {
      const tenantId = principal.tenantId
      yield* throttle(tenantId, HARD_LIMITS.passwordAssessment, principal.userId)
      const person = yield* withDb(personOf(tenantId, principal.userId)).pipe(Effect.orDie)
      if (person === undefined) return yield* new UserNotFound()
      const door = yield* withDb(passwordDoor(tenantId, person)).pipe(Effect.orDie)
      if (door === undefined) return yield* new PasswordUnavailable()
      const subject = yield* withDb(secretSubjectOf(tenantId, person.id)).pipe(Effect.orDie)
      return yield* door.binding.assess({ secret: input.password, subject })
    }),

    setPassword: Effect.fn('Auth.email.setPassword')(function* (principal, input) {
      const tenantId = principal.tenantId
      // the digest is worked out before the lock, as an administrator's is
      const person = yield* withDb(personOf(tenantId, principal.userId)).pipe(Effect.orDie)
      if (person === undefined) return yield* new UserNotFound()
      yield* guardDemo(tenantId, person.id)
      const door = yield* withDb(passwordDoor(tenantId, person)).pipe(Effect.orDie)
      if (door === undefined) return yield* new PasswordUnavailable()
      const standing = yield* withDb(credentialOf(tenantId, person.id, door.id)).pipe(Effect.orDie)
      if (standing?.credentialHash != null) {
        yield* withDb(throttle(tenantId, HARD_LIMITS.passwordBySelf, person.id))
        const right =
          input.currentPassword !== undefined &&
          (yield* door.binding.verify({
            secret: input.currentPassword,
            credentialHash: standing.credentialHash,
          }))
        if (!right) return yield* new PasswordIncorrect()
      } else if (person.emailVerifiedAt === null) {
        // somebody with no password yet sets one only on a proven address
        return yield* new EmailUnverified()
      } else {
        // a first password is a new way in: the session in hand shows it
        // is its owner's first, since there is no old password to ask for
        yield* withDb(requireReauthenticated(tenantId, principal.sessionId)).pipe(
          Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        )
        // no password to check, and a digest to work out all the same:
        // counted as a try at one would be
        yield* withDb(throttle(tenantId, HARD_LIMITS.passwordBySelf, person.id))
      }
      const prepared = yield* door.binding.prepare({
        secret: input.newPassword,
        subject: yield* withDb(secretSubjectOf(tenantId, person.id)).pipe(Effect.orDie),
      })
      if (!prepared.ok) return yield* new AuthBindingCredentialInvalid({ checks: prepared.checks })
      yield* inLock(
        tenantId,
        Effect.gen(function* () {
          const again = yield* personOf(tenantId, person.id)
          if (again === undefined) return yield* new UserNotFound()
          const currentDoor = yield* passwordDoor(tenantId, again)
          if (currentDoor === undefined || currentDoor.id !== door.id)
            return yield* new PasswordUnavailable()
          // Hashing and checking the old password stay outside the tenant
          // lock. Their authority does not: a reset or a session revocation
          // that committed meanwhile must win over this waiting request.
          const session = yield* db.query((k) =>
            k
              .selectFrom('Session')
              .select('id')
              .where('tenantId', '=', tenantId)
              .where('userId', '=', person.id)
              .where('id', '=', principal.sessionId)
              .where('expiresAt', '>', sql<Date>`statement_timestamp()`)
              .where(sql<boolean>`case when device = 'shared' then
                  coalesce(last_used_at, created_at) > statement_timestamp() - make_interval(secs => ${SHARED_DEVICE_IDLE_SECONDS})
                  else ${
                    config.sessionIdleSeconds === undefined
                      ? sql<boolean>`true`
                      : sql<boolean>`coalesce(last_used_at, created_at) > statement_timestamp() - make_interval(secs => ${config.sessionIdleSeconds})`
                  } end`)
              .forShare()
              .executeTakeFirst(),
          )
          if (session === undefined) return yield* new ReauthenticationRequired()
          const current = yield* credentialOf(tenantId, person.id, door.id)
          if (
            current?.id !== standing?.id ||
            current?.credentialHash !== standing?.credentialHash
          ) {
            return yield* new PasswordIncorrect()
          }
          if (standing?.credentialHash == null) {
            if (again.emailVerifiedAt === null) return yield* new EmailUnverified()
            yield* requireReauthenticated(tenantId, principal.sessionId)
          }
          // every other session ends; the one that changed it goes on
          yield* writeCredential(
            tenantId,
            again,
            door,
            prepared.credentialHash,
            principal.sessionId,
            principal,
          )
        }),
      )
    }),

    reauthenticate: Effect.fn('Auth.email.reauthenticate')(function* (principal, proof) {
      const tenantId = principal.tenantId
      const person = yield* withDb(personOf(tenantId, principal.userId)).pipe(Effect.orDie)
      if (person === undefined) return yield* new UserNotFound()
      const own = yield* withDb(ownProofOf(tenantId, person)).pipe(Effect.orDie)
      if (own?.method !== proof.method) return yield* new ReauthenticationMethodUnavailable()
      if (own.method === 'password' && proof.method === 'password') {
        // tried as a current password is tried when it is changed
        yield* withDb(throttle(tenantId, HARD_LIMITS.passwordBySelf, person.id))
        const right = yield* own.door.binding.verify({
          secret: proof.password,
          credentialHash: own.credentialHash,
        })
        if (!right) return yield* new PasswordIncorrect()
      } else {
        // counted where a wrong code rolls nothing back
        yield* withDb(throttle(tenantId, HARD_LIMITS.reauthenticationCodeBySelf, person.id))
      }
      const until = yield* withDb(
        transaction(
          Effect.gen(function* () {
            if (proof.method === 'code') {
              const right = yield* reauthentication.takeCode(
                tenantId,
                principal.sessionId,
                proof.code,
              )
              if (!right) return yield* new ReauthenticationCodeInvalid()
            }
            return yield* reauthentication.mark(
              tenantId,
              principal.sessionId,
              proof.method === 'code' ? 'code' : 'password',
            )
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      // the session ended between the question and the answer
      if (until === undefined) return yield* new ReauthenticationRequired()
      return { until }
    }),

    sendReauthenticationCode: Effect.fn('Auth.email.sendReauthenticationCode')(
      function* (principal, locale) {
        const tenantId = principal.tenantId
        const person = yield* withDb(personOf(tenantId, principal.userId)).pipe(Effect.orDie)
        if (person === undefined) return yield* new UserNotFound()
        const own = yield* withDb(ownProofOf(tenantId, person)).pipe(Effect.orDie)
        if (own?.method !== 'code') return yield* new ReauthenticationMethodUnavailable()
        // a code is mail somebody is sent, counted as a link to them is
        yield* withDb(throttle(tenantId, HARD_LIMITS.mailBySelf, person.id))
        const code = yield* withDb(
          transaction(reauthentication.issueCode(tenantId, principal.sessionId)),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
        // the session ended between the question and the answer; nothing to send it to
        if (code === undefined) return yield* new ReauthenticationMethodUnavailable()
        const slug = (yield* withDb(tenantSlug(tenantId)).pipe(Effect.orDie)).slug
        const origin = yield* origins
          .resolve({ id: tenantId, slug })
          .pipe(Effect.option, Effect.map(Option.getOrNull))
        const message = noticeFor('reauthentication-code', locale, {
          to: own.email,
          workspace: yield* workspaceOf(tenantId),
          origin: origin === null ? null : origin.toString(),
          code: Redacted.value(code),
        })
        yield* mailer
          .send({ to: own.email, ...message })
          .pipe(
            Effect.catchTag('MailUnavailable', (failed) =>
              withDb(reauthentication.dropCode(tenantId, principal.sessionId)).pipe(
                Effect.orDie,
                Effect.andThen(
                  Effect.logWarning('a code could not be mailed and was taken back').pipe(
                    Effect.annotateLogs({ tenantId, reason: failed.reason }),
                  ),
                ),
                Effect.andThen(Effect.fail(new MailNotSent())),
              ),
            ),
          )
      },
    ),
  }
}
