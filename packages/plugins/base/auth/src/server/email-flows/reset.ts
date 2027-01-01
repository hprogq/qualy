import { Effect, Option, Redacted } from 'effect'
import { currentRequestContext } from '@qualy/api-kit/request'
import { normalizeEmail } from '@qualy/auth-contract/email'
import type { SecretChecks } from '@qualy/auth-contract/login'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { type CaptchaProof, captchaPurpose, CaptchaRequired } from '@qualy/plugin-captcha/contract'
import { RESET_PASSWORD_PATH } from '../../constants.ts'
import { isDemoAccount } from '../demo-accounts.ts'
import { AuthBindingCredentialInvalid, ChallengeInvalid } from '../errors.ts'
import { HARD_LIMITS, RISK_RULES } from '../limiter.ts'
import { mailFor } from '../mail.ts'
import { networkKeyOf } from '../network.ts'
import { secretSubjectOf } from '../secret-subject.ts'
import type { EmailBasics } from './basics.ts'
import {
  digest,
  openChallenge,
  PASSWORD_LINKS,
  redeemChallenge,
  retireChallenges,
} from './challenges.ts'
import type { EmailDeps } from './deps.ts'
import { markProven, type Person, personByVerifiedEmail, personOf } from './people.ts'

// A forgotten password, set anew from a link, and the first one of an account
// nobody has signed in to yet, which the same page sets from a link of its own.

/** how long somebody turned away for presenting a link twice at once is told to wait */
const RETRY_SOON = 2

/** what a reset challenge protects; a proof for it is worth nothing anywhere else */
export const PASSWORD_RESET_CAPTCHA = captchaPurpose('auth/password-reset')

export interface PasswordReset {
  readonly requestReset: (input: {
    readonly email: string
    readonly locale: SupportedLocale
    /** what the browser sent back after meeting a challenge */
    readonly captcha?: CaptchaProof
  }) => Effect.Effect<void, TooManyAttempts | CaptchaRequired>
  /**
   * Whether a link would still be taken, without taking it; and, where it sets
   * the first password of an account, by which address that signs in.
   */
  readonly inspectReset: (input: {
    readonly token: string
  }) => Effect.Effect<{ readonly first?: { readonly email: string } }, ChallengeInvalid>
  /** the checks the password a reset link would set is held to, while it is typed */
  readonly assessReset: (input: {
    readonly token: string
    readonly password: string
  }) => Effect.Effect<SecretChecks, ChallengeInvalid | TooManyAttempts>
  readonly redeemReset: (input: {
    readonly token: string
    readonly password: string
  }) => Effect.Effect<void, ChallengeInvalid | AuthBindingCredentialInvalid | TooManyAttempts>
}

export const makePasswordReset = (
  deps: EmailDeps,
  { throttle, issueChallenge, linkTo, passwordDoor, deliver, writeCredential, inLock }: EmailBasics,
): PasswordReset => {
  const { withDb, demoAccounts, tenants, limiter, captcha, scope } = deps

  /**
   * Whether a link still stands for the person it was made for. A forgotten
   * password is set only on an address proven theirs; a first one on the
   * account as it was when the link was made, and where the link was mailed,
   * only while that is still the address on file.
   */
  const stands = (
    link: { readonly purpose: string; readonly targetEmail: string | null },
    person: Person,
  ) =>
    link.purpose === 'activate'
      ? person.email !== null && (link.targetEmail === null || link.targetEmail === person.email)
      : person.emailVerifiedAt !== null

  /**
   * The person a reset link is for and the door it would set a password
   * at, when redeeming it now would get that far; read, not taken. The
   * same conditions redeemReset holds a link to.
   */
  const openReset = (token: string) =>
    Effect.gen(function* () {
      const tenant = yield* tenants.resolve.pipe(Effect.option)
      if (Option.isNone(tenant)) return yield* new ChallengeInvalid()
      const tenantId = tenant.value.id
      return yield* withDb(
        Effect.gen(function* () {
          const open = yield* openChallenge(token, PASSWORD_LINKS)
          if (open === undefined || open.tenantId !== tenantId) return yield* new ChallengeInvalid()
          const person = yield* personOf(tenantId, open.userId)
          if (person === undefined || !stands(open, person)) return yield* new ChallengeInvalid()
          const door = yield* passwordDoor(tenantId, person)
          if (door === undefined) return yield* new ChallengeInvalid()
          return { tenantId, person, door, first: open.purpose === 'activate' }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    })

  /**
   * The reset links being redeemed in this process right now, by digest.
   *
   * Only one redemption of a link can ever set a password, so a second
   * one arriving while the first is still working out its digest is
   * turned away rather than queued behind it: a link is anonymous to
   * present, and every copy of it presented at once would otherwise be
   * one more hash in the line every sign-in waits in.
   */
  const redeeming = new Set<string>()

  const oneAtATime = <A, E, R>(token: string, body: Effect.Effect<A, E, R>) => {
    const key = digest(token)
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        if (redeeming.has(key)) return false
        redeeming.add(key)
        return true
      }),
      (mine): Effect.Effect<A, E | TooManyAttempts, R> =>
        mine ? body : Effect.fail(new TooManyAttempts({ retryAfterSeconds: RETRY_SOON })),
      (mine) =>
        Effect.sync(() => {
          if (mine) redeeming.delete(key)
        }),
    )
  }

  return {
    requestReset: Effect.fn('Auth.email.requestReset')(function* ({
      email,
      locale,
      captcha: proof,
    }) {
      const tenant = yield* tenants.resolve.pipe(Effect.option)
      if (Option.isNone(tenant)) return
      const tenantId = tenant.value.id
      const context = Option.getOrUndefined(yield* currentRequestContext)
      const normalized = normalizeEmail(email) ?? email.trim().toLowerCase()
      // an exit as the sign-in limits count one: an IPv6 address by its /64
      const place = context?.clientIp === undefined ? 'unknown' : networkKeyOf(context.clientIp)
      // Everything up to the lookup is the same for an address nobody has,
      // one that is not verified and one without a password: the answers
      // must not tell them apart.
      yield* withDb(
        Effect.gen(function* () {
          const fuse = yield* limiter.consumeHard(tenantId, HARD_LIMITS.resetByAddressHard, place)
          if (!fuse.allowed) {
            return yield* new TooManyAttempts({ retryAfterSeconds: fuse.retryAfterSeconds })
          }
          const here = yield* limiter.observeRisk(tenantId, RISK_RULES.resetByAddressRisk, place)
          // counted as it is weighed, like sign-in: requests arriving
          // together cannot all find the address unasked-for
          const again = yield* limiter.observeRisk(
            tenantId,
            RISK_RULES.resetByIdentifierRisk,
            normalized,
          )
          if (
            here.challengeRequired ||
            again.challengeRequired ||
            context?.clientIp === undefined
          ) {
            const guarded = yield* captcha.guard({
              tenantId,
              purpose: PASSWORD_RESET_CAPTCHA,
              bindingKey: normalized,
              ...(proof === undefined ? {} : { proof }),
            })
            if (guarded.kind === 'required') {
              return yield* new CaptchaRequired({
                provider: guarded.prompt.provider,
                challenge: { ...guarded.prompt.challenge },
              })
            }
          }
          // only now, past the challenge, does the request count against
          // the mail this address may be sent
          const quota = yield* limiter.consumeHard(
            tenantId,
            HARD_LIMITS.resetMailByIdentifierHard,
            normalized,
          )
          if (!quota.allowed) {
            return yield* new TooManyAttempts({ retryAfterSeconds: quota.retryAfterSeconds })
          }
        }),
      )
      // The answer is given here, once the request is counted: whether the
      // address has anybody behind it is found out after, on a fiber of its
      // own, so an address somebody holds - a lock, a link written, a
      // commit - takes the requester no longer than one nobody does.
      yield* Effect.forkIn(
        Effect.gen(function* () {
          // looked up before anything is locked: an address nobody holds,
          // which is what a stream of made-up ones is, costs nobody the
          // tenant's row, the queue every structural write waits in.
          // Whoever it names is asked about again inside the lock
          const candidate = yield* withDb(personByVerifiedEmail(tenantId, normalized))
          if (candidate === undefined) return
          const issued = yield* inLock(
            tenantId,
            Effect.gen(function* () {
              const found = yield* personByVerifiedEmail(tenantId, normalized)
              if (found === undefined) return undefined
              const person = yield* personOf(tenantId, found.id)
              if (person === undefined) return undefined
              // a shared demonstration account is never reset, and says so
              // to nobody: the answer is the one any other address gets
              if (isDemoAccount(demoAccounts, tenant.value.slug, person.email)) return undefined
              if ((yield* passwordDoor(tenantId, person)) === undefined) return undefined
              return yield* issueChallenge(tenantId, person.id, 'reset', null)
            }),
          ).pipe(
            // a link nobody can be sent is the answer every other address
            // gets: whether this one has a person behind it stays unsaid
            Effect.catchTag('AUTH_MAIL_NOT_SENT', () => Effect.succeed(undefined)),
          )
          if (issued === undefined) return
          const link = yield* withDb(
            linkTo(tenantId, RESET_PASSWORD_PATH, { token: Redacted.value(issued.token) }),
          )
          // a failure is spent and logged rather than told to a stranger
          yield* deliver(
            tenantId,
            issued.id,
            normalized,
            mailFor('reset', locale, link, { to: normalized, workspace: tenant.value.name }),
          )
        }).pipe(
          Effect.ignoreCause({
            log: 'Warn',
            message: 'a reset link could not be issued or sent',
          }),
        ),
        scope,
      )
    }),

    inspectReset: Effect.fn('Auth.email.inspectReset')(function* ({ token }) {
      const { person, first } = yield* openReset(token)
      return first ? { first: { email: person.email! } } : {}
    }),

    assessReset: Effect.fn('Auth.email.assessReset')(function* ({ token, password }) {
      const { tenantId, person, door } = yield* openReset(token)
      yield* throttle(tenantId, HARD_LIMITS.passwordAssessment, `reset:${person.id}`)
      const subject = yield* withDb(secretSubjectOf(tenantId, person.id)).pipe(Effect.orDie)
      return yield* door.binding.assess({ secret: password, subject })
    }),

    redeemReset: Effect.fn('Auth.email.redeemReset')(function* ({ token, password }) {
      // The link is looked at, and the digest worked out, before anything
      // is locked, as a password set any other way is: a link nobody
      // issued costs nobody a lock, and a digest that queues behind others
      // holds the tenant's row for none of that time. Whether it may still
      // be written is asked again inside the lock.
      const { tenantId, person: asked, door: askedAt } = yield* openReset(token)
      // a password judged through the link, counted as one judged while
      // typed is: a link that keeps being handed passwords the door will
      // not take is never taken up, and could be handed them forever
      yield* throttle(tenantId, HARD_LIMITS.passwordAssessment, `reset:${asked.id}`)
      yield* oneAtATime(
        token,
        Effect.gen(function* () {
          const prepared = yield* askedAt.binding.prepare({
            secret: password,
            subject: yield* withDb(secretSubjectOf(tenantId, asked.id)).pipe(Effect.orDie),
          })
          if (!prepared.ok)
            return yield* new AuthBindingCredentialInvalid({ checks: prepared.checks })
          yield* inLock(
            tenantId,
            Effect.gen(function* () {
              const taken = yield* redeemChallenge(token, PASSWORD_LINKS)
              if (taken === undefined || taken.tenantId !== tenantId || taken.userId !== asked.id)
                return yield* new ChallengeInvalid()
              const person = yield* personOf(tenantId, taken.userId)
              // the person may have lost the address the link went to since
              if (person === undefined || !stands(taken, person))
                return yield* new ChallengeInvalid()
              const door = yield* passwordDoor(tenantId, person)
              if (door === undefined || door.id !== askedAt.id) return yield* new ChallengeInvalid()
              // everywhere they were signed in ends: whoever else knew the
              // old password is now on the outside
              yield* writeCredential(tenantId, person, door, prepared.credentialHash, undefined, {
                tenantId,
                userId: person.id,
                sessionId: '',
              })
              // the password is set: every other reset link still open is
              // spent with this one, in the same lock, so two used at once
              // cannot both set it
              yield* retireChallenges(tenantId, person.id, PASSWORD_LINKS)
              // whoever followed a link out of a mail reads that address
              if (taken.targetEmail !== null && person.emailVerifiedAt === null)
                yield* markProven(tenantId, person.id, taken.targetEmail)
            }),
          )
        }),
      )
    }),
  }
}
