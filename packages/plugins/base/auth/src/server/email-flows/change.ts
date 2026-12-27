import { Effect, Option, Redacted } from 'effect'
import { sql } from 'kysely'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import { ReauthenticationRequired } from '@qualy/auth-contract/sign-in-failure'
import { defaultLocale, type SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'
import { UserUpdated } from '../../actions.ts'
import { CONFIRM_EMAIL_PATH } from '../../constants.ts'
import { actorOf } from '../audit-actor.ts'
import { db } from '../db.ts'
import {
  ChallengeInvalid,
  DemoAccountLocked,
  MailNotSent,
  SystemAccountProtected,
  UserEmailConflict,
  UserNotFound,
} from '../errors.ts'
import { HARD_LIMITS } from '../limiter.ts'
import { mailFor } from '../mail.ts'
import { requireReauthenticated } from '../reauthentication.ts'
import type { EmailBasics } from './basics.ts'
import { redeemChallenge, retireChallenges } from './challenges.ts'
import type { EmailDeps } from './deps.ts'
import { emailTaken, endSessions, personOf } from './people.ts'

// Moving an account to another address.

export interface EmailChange {
  readonly requestChange: (
    principal: Principal,
    input: { readonly newEmail: string; readonly locale: SupportedLocale },
  ) => Effect.Effect<
    void,
    | UserEmailConflict
    | SystemAccountProtected
    | MailNotSent
    | TooManyAttempts
    | UserNotFound
    | DemoAccountLocked
    | ReauthenticationRequired
  >
  /**
   * Moves the account to the address a change link went to. Every session
   * of the person's ends but the one the link was followed in, when it was
   * followed in one of theirs; the address left behind, when it was
   * proven, is told.
   */
  readonly redeemChange: (
    token: string,
    context?: {
      /** the language the notice to the old address is written in */
      readonly locale?: SupportedLocale
      /** who followed the link, when anybody was signed in where they did */
      readonly viewer?: Principal
    },
  ) => Effect.Effect<void, ChallengeInvalid | UserEmailConflict>
  /**
   * Tells an address it is no longer somebody's, after an administrator
   * moved the account to another: the address was proven, and it is where
   * somebody who did not ask for the move finds out. Sent after the
   * answer, on its own; a relay that fails costs the notice, never the
   * change. `signedOut` says whether the change signed anybody out.
   */
  readonly tellAddressLeft: (
    tenantId: string,
    input: { readonly to: string; readonly signedOut: boolean; readonly locale: SupportedLocale },
  ) => Effect.Effect<void>
}

export const makeEmailChange = (
  deps: EmailDeps,
  {
    workspaceOf,
    tellLeft,
    throttle,
    issueChallenge,
    linkTo,
    deliver,
    inLock,
    unlessIssued,
  }: EmailBasics,
): EmailChange => {
  const { withDb, guardDemo, audit, tenants } = deps

  return {
    requestChange: Effect.fn('Auth.email.requestChange')(function* (principal, input) {
      const normalized = normalizeEmail(input.newEmail)
      if (normalized === null) return yield* new UserEmailConflict()
      const issued = yield* inLock(
        principal.tenantId,
        Effect.gen(function* () {
          const person = yield* personOf(principal.tenantId, principal.userId)
          if (person === undefined) return yield* new UserNotFound()
          // the recovery account's address is the seed's to set
          if (person.isSystem) return yield* new SystemAccountProtected()
          yield* guardDemo(principal.tenantId, person.id)
          // where the account's mail goes is where it is recovered from:
          // a session alone does not move it
          yield* requireReauthenticated(principal.tenantId, principal.sessionId)
          // counted before the address is looked up, and kept when it is
          // somebody's: asking is how anybody would learn whose it is
          yield* throttle(principal.tenantId, HARD_LIMITS.mailBySelf, principal.userId)
          if ((yield* emailTaken(principal.tenantId, normalized, person.id)) !== undefined) {
            return undefined
          }
          return yield* issueChallenge(principal.tenantId, person.id, 'change', normalized)
        }),
      )
      if (issued === undefined) return yield* new UserEmailConflict()
      const link = yield* withDb(
        linkTo(principal.tenantId, CONFIRM_EMAIL_PATH, {
          purpose: 'change',
          token: Redacted.value(issued.token),
        }),
      ).pipe(Effect.orDie)
      // to the new address: following the link is what proves it theirs
      yield* deliver(
        principal.tenantId,
        issued.id,
        normalized,
        mailFor('change', input.locale, link, {
          to: normalized,
          workspace: yield* workspaceOf(principal.tenantId),
        }),
      )
    }),

    redeemChange: Effect.fn('Auth.email.redeemChange')(function* (token, context = {}) {
      const tenant = yield* tenants.resolve.pipe(Effect.option)
      if (Option.isNone(tenant)) return yield* new ChallengeInvalid()
      const tenantId = tenant.value.id
      yield* unlessIssued(tenantId, token, 'change')
      const left = yield* inLock(
        tenantId,
        Effect.gen(function* () {
          const taken = yield* redeemChallenge(token, 'change')
          if (taken === undefined || taken.tenantId !== tenantId)
            return yield* new ChallengeInvalid()
          const person = yield* personOf(tenantId, taken.userId)
          if (person === undefined || person.isSystem) return yield* new ChallengeInvalid()
          if ((yield* emailTaken(tenantId, taken.targetEmail!, person.id)) !== undefined) {
            return yield* new UserEmailConflict()
          }
          yield* db.query((k) =>
            k
              .updateTable('User')
              .set({
                email: taken.targetEmail,
                emailVerifiedAt: sql<Date>`now()`,
                version: sql<number>`version + 1`,
                updatedAt: sql<Date>`now()`,
              })
              .where('tenantId', '=', tenantId)
              .where('id', '=', person.id)
              .execute(),
          )
          // Whoever was signed in as them is signed out: the account is
          // reached through another address now. The session the link was
          // followed in stays, when it is one of theirs.
          const viewer = context.viewer
          yield* endSessions(
            tenantId,
            person.id,
            viewer !== undefined && viewer.tenantId === tenantId && viewer.userId === person.id
              ? viewer.sessionId
              : undefined,
          )
          // links to the old address are links to somebody else's inbox now
          yield* retireChallenges(tenantId, person.id, ['verify', 'reset', 'change'])
          yield* audit.record(UserUpdated, {
            tenantId,
            actor: yield* actorOf(tenantId, { tenantId, userId: person.id, sessionId: '' }),
            target: { id: person.id, label: person.displayName },
            ...(person.primaryOrgNodeId === null
              ? {}
              : { organizationId: person.primaryOrgNodeId }),
            details: { changes: [{ field: 'email', from: null, to: null }] },
          })
          // the address they could show was theirs is the one to tell
          return person.emailVerifiedAt === null ? null : person.email
        }),
      )
      if (left === null) return
      yield* tellLeft(tenantId, 'email-changed', {
        to: left,
        locale: context.locale ?? defaultLocale,
        signedOut: true,
      })
    }),

    tellAddressLeft: (tenantId, input) =>
      tellLeft(tenantId, 'email-changed-by-administrator', input),
  }
}
