import { Effect } from 'effect'
import { sql } from 'kysely'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import type { Principal } from '@qualy/rbac-contract'
import { BindingRevoked, BindingWritten } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { db } from '../db.ts'
import { retireChallenges } from '../email-flows/challenges.ts'
import {
  AuthBindingAudienceExcluded,
  AuthBindingCredentialInvalid,
  AuthBindingNotFound,
  AuthBindingUnsupported,
  AuthBindingUserFieldMissing,
  ProviderNotFound,
  SystemAccountProtected,
} from '../errors.ts'
import { HARD_LIMITS } from '../limiter.ts'
import { requireReauthenticated } from '../reauthentication.ts'
import { recoveryDoorTypes } from '../recovery.ts'
import { secretSubjectOf } from '../secret-subject.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { deleteUserSessions, entrancesOf, liveBinding, providerGuard } from './doors.ts'

// The ways in an administrator gives somebody, changes, or takes away.

export const makeUserBindings = (
  deps: UsersDeps,
  { writeBinding, administered, requireAccount }: UsersAuthority,
) => {
  const { guardDemo, audit, drivers, withDb, limiter } = deps

  return {
    /**
     * The checks a credential typed for one person at one door is held to,
     * while it is typed: asked of the driver with the same facts putBinding
     * hands it, behind the same authority, and without making a digest.
     */
    assessBinding: Effect.fn('Iam.users.assessBinding')(function* (
      tenantId: string,
      userId: string,
      providerId: string,
      input: { secret: string },
      as: Principal,
    ) {
      // authority first: somebody without it learns nothing about the person,
      // the door, or what a credential there is held to
      const user = yield* withDb(administered(tenantId, userId, as)).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
      if (user.isSystem) return yield* new SystemAccountProtected()
      yield* requireAccount(tenantId, userId, as)
      yield* guardDemo(tenantId, userId)
      const provider = yield* withDb(providerGuard(tenantId, providerId)).pipe(Effect.orDie)
      if (!provider) return yield* new ProviderNotFound()
      const driver = (yield* drivers.forType(provider.type))?.driver
      const binding = driver?.binding
      if (binding?.mode !== 'managed' || driver?.resolution.mode !== 'user-field') {
        return yield* new AuthBindingUnsupported()
      }
      // a guess estimate costs the server's only thread; typed pauses ask
      // for a handful a minute, and a loop is refused
      const judged = yield* limiter.consumeHard(tenantId, HARD_LIMITS.passwordAssessment, as.userId)
      if (!judged.allowed) {
        return yield* new TooManyAttempts({ retryAfterSeconds: judged.retryAfterSeconds })
      }
      const subject = yield* withDb(secretSubjectOf(tenantId, userId)).pipe(Effect.orDie)
      return yield* binding.assess({ secret: input.secret, subject })
    }),

    /**
     * Sets the credential one person proves at one door, whole.
     *
     * Only for a door whose driver lets an administrator manage it, and only
     * for somebody the door can find: a password door signs in by the
     * person's email, so a password for somebody without one could never be
     * used. The driver turns what was typed into what is stored before the
     * transaction opens - a digest costs most of a second, and holding the
     * tenant's row lock across it would queue every other write behind one
     * password. Everything that decides whether the write may happen is asked
     * again inside the lock. Replacing a credential ends the sessions: a
     * changed password that leaves the old session alive has not locked
     * anybody out. A temporary one opens no session itself: the person who
     * proves it puts their own in its place first (sign-in/renewing.ts).
     */
    putBinding: Effect.fn('Iam.users.putBinding')(function* (
      tenantId: string,
      userId: string,
      providerId: string,
      input: { secret: string; /** good for one sign-in */ temporary?: boolean },
      as: Principal,
    ) {
      // authority first, so somebody without it learns nothing about the
      // person or what a valid credential looks like, and costs no digest
      const before = yield* withDb(administered(tenantId, userId, as)).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
      if (before.isSystem) return yield* new SystemAccountProtected()
      yield* requireAccount(tenantId, userId, as)
      yield* guardDemo(tenantId, userId)
      // a way in set for oneself is a new way into one's own account, from
      // whichever screen: the session in hand shows it is its owner's first
      if (userId === as.userId) {
        yield* withDb(requireReauthenticated(tenantId, as.sessionId)).pipe(
          Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        )
      }
      const provider = yield* withDb(providerGuard(tenantId, providerId)).pipe(Effect.orDie)
      if (!provider) return yield* new ProviderNotFound()
      const driver = (yield* drivers.forType(provider.type))?.driver
      const binding = driver?.binding
      if (binding?.mode !== 'managed' || driver?.resolution.mode !== 'user-field') {
        return yield* new AuthBindingUnsupported()
      }
      const field = driver.resolution.field
      if (before[field] === null) return yield* new AuthBindingUserFieldMissing({ field })
      const prepared = yield* binding.prepare({
        secret: input.secret,
        subject: yield* withDb(secretSubjectOf(tenantId, userId)).pipe(Effect.orDie),
      })
      if (!prepared.ok) return yield* new AuthBindingCredentialInvalid({ checks: prepared.checks })

      return yield* writeBinding(tenantId, () =>
        Effect.gen(function* () {
          const user = yield* administered(tenantId, userId, as)
          if (user.isSystem) return yield* new SystemAccountProtected()
          yield* requireAccount(tenantId, userId, as)
          if (user[field] === null) return yield* new AuthBindingUserFieldMissing({ field })
          const admitted = yield* entrancesOf(tenantId, userId, user.userTypeId)
          if (admitted.find((entrance) => entrance.providerId === providerId)?.admits !== true) {
            return yield* new AuthBindingAudienceExcluded()
          }
          const standing = yield* liveBinding(tenantId, userId, providerId)
          const bindingId =
            standing === undefined
              ? (yield* db.query((k) =>
                  k
                    .insertInto('UserAuthBinding')
                    .values({
                      tenantId,
                      userId,
                      authProviderId: providerId,
                      // the door finds the person by their own field; the
                      // binding holds the credential and nothing else
                      subject: null,
                      credentialHash: prepared.credentialHash,
                      credentialTemporary: input.temporary === true,
                    })
                    .returning('id')
                    .executeTakeFirstOrThrow(),
                )).id
              : (yield* db.query((k) =>
                  k
                    .updateTable('UserAuthBinding')
                    .set({
                      credentialHash: prepared.credentialHash,
                      credentialTemporary: input.temporary === true,
                    })
                    .where('tenantId', '=', tenantId)
                    .where('id', '=', standing.id)
                    .returning('id')
                    .executeTakeFirstOrThrow(),
                )).id
          const endedSessions =
            standing === undefined ? 0 : yield* deleteUserSessions(tenantId, userId)
          // a replaced credential is somebody taking the account back: a move
          // to another address asked for before it goes with the sessions
          if (standing !== undefined) yield* retireChallenges(tenantId, userId, ['change'])
          yield* audit.record(BindingWritten, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: user.id, label: user.displayName },
            organizationId: user.primaryOrgNodeId!,
            details: {
              providerId,
              bindingId,
              replaced: standing !== undefined,
              temporary: input.temporary === true,
              endedSessions,
            },
          })
          return bindingId
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    /**
     * Sets somebody's password from the operator's shell rather than from a
     * screen (`qualy auth set-password`): how the accounts an imported
     * baseline carries are given this deployment's own passwords before it
     * is opened.
     *
     * Nobody is signed in, so nobody's authority is asked; the shell and the
     * database are the authority, and the audit trail names the system as the
     * actor, from the cli. Everything else is `putBinding`'s: the tenant's
     * password door, the same strength rules judged against the person, the
     * same locked write, and the sessions and pending address changes end
     * with the old credential. It is also the one way to reach the system
     * account, which no screen may change - rotating its password keeps the
     * recovery channel whole rather than breaking it.
     */
    setPasswordAsOperator: Effect.fn('Iam.users.setPasswordAsOperator')(function* (input: {
      tenantSlug: string
      email: string
      secret: string
    }) {
      const refused = (reason: string) => Effect.succeed({ refused: reason } as const)
      const email = normalizeEmail(input.email)
      if (email === null) return yield* refused(`${input.email} is not an email address`)
      const tenant = yield* withDb(
        db.query((k) =>
          k
            .selectFrom('Tenant')
            .select('id')
            .where('slug', '=', input.tenantSlug)
            .executeTakeFirst(),
        ),
      ).pipe(Effect.orDie)
      if (tenant === undefined) return yield* refused(`no tenant ${input.tenantSlug}`)
      const tenantId = tenant.id
      const user = yield* withDb(
        db.query((k) =>
          k
            .selectFrom('User')
            .select(['id', 'userTypeId'])
            .where('tenantId', '=', tenantId)
            .where('email', '=', email)
            .where('deletedAt', 'is', null)
            .executeTakeFirst(),
        ),
      ).pipe(Effect.orDie)
      if (user === undefined) return yield* refused(`nobody in ${input.tenantSlug} has ${email}`)
      const doorTypes = recoveryDoorTypes(yield* drivers.all)
      const door = yield* withDb(
        db.query((k) =>
          k
            .selectFrom('AuthProvider')
            .select(['id', 'type'])
            .where('tenantId', '=', tenantId)
            .where('isSystem', '=', true)
            .where('deletedAt', 'is', null)
            .where('type', 'in', doorTypes.length === 0 ? [''] : doorTypes)
            .executeTakeFirst(),
        ),
      ).pipe(Effect.orDie)
      const binding = door === undefined ? undefined : (yield* drivers.forType(door.type))?.driver
      if (door === undefined || binding?.binding?.mode !== 'managed') {
        return yield* refused(`${input.tenantSlug} has no password door`)
      }
      const prepared = yield* binding.binding.prepare({
        secret: input.secret,
        subject: yield* withDb(secretSubjectOf(tenantId, user.id)).pipe(Effect.orDie),
      })
      if (!prepared.ok) {
        const failed = Object.entries(prepared.checks)
          .filter(([, holds]) => !holds)
          .map(([rule]) => rule)
        return yield* refused(`the password is not acceptable: ${failed.join(', ')}`)
      }
      return yield* writeBinding(tenantId, () =>
        Effect.gen(function* () {
          const current = yield* db.query((k) =>
            k
              .selectFrom('User')
              .select(['id', 'displayName', 'primaryOrgNodeId', 'userTypeId'])
              .where('tenantId', '=', tenantId)
              .where('id', '=', user.id)
              .where('deletedAt', 'is', null)
              .executeTakeFirst(),
          )
          if (current === undefined) return { refused: `${email} was removed meanwhile` } as const
          const admitted = yield* entrancesOf(tenantId, current.id, current.userTypeId)
          if (admitted.find((entrance) => entrance.providerId === door.id)?.admits !== true) {
            return { refused: `the password door does not admit ${email}` } as const
          }
          const standing = yield* liveBinding(tenantId, current.id, door.id)
          const bindingId =
            standing === undefined
              ? (yield* db.query((k) =>
                  k
                    .insertInto('UserAuthBinding')
                    .values({
                      tenantId,
                      userId: current.id,
                      authProviderId: door.id,
                      subject: null,
                      credentialHash: prepared.credentialHash,
                    })
                    .returning('id')
                    .executeTakeFirstOrThrow(),
                )).id
              : (yield* db.query((k) =>
                  k
                    .updateTable('UserAuthBinding')
                    .set({ credentialHash: prepared.credentialHash, credentialTemporary: false })
                    .where('tenantId', '=', tenantId)
                    .where('id', '=', standing.id)
                    .returning('id')
                    .executeTakeFirstOrThrow(),
                )).id
          const endedSessions = yield* deleteUserSessions(tenantId, current.id)
          yield* retireChallenges(tenantId, current.id, ['change'])
          yield* audit.record(BindingWritten, {
            tenantId,
            actor: { kind: 'system', label: 'qualy auth set-password' },
            source: 'cli',
            target: { id: current.id, label: current.displayName },
            organizationId: current.primaryOrgNodeId!,
            details: {
              providerId: door.id,
              bindingId,
              replaced: standing !== undefined,
              endedSessions,
            },
          })
          return { userId: current.id, replaced: standing !== undefined, endedSessions } as const
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    /**
     * Withdraws one person's binding to one door.
     *
     * Withdrawn, never erased - who could come in as whom, and until when,
     * is history - and the sessions end with it for the reason a replaced
     * password ends them. Works for any binding, including one only the
     * person could have made.
     */
    revokeBinding: Effect.fn('Iam.users.revokeBinding')(function* (
      tenantId: string,
      userId: string,
      providerId: string,
      as: Principal,
    ) {
      yield* writeBinding(tenantId, () =>
        Effect.gen(function* () {
          const user = yield* administered(tenantId, userId, as)
          if (user.isSystem) return yield* new SystemAccountProtected()
          yield* requireAccount(tenantId, userId, as)
          yield* guardDemo(tenantId, userId)
          const standing = yield* liveBinding(tenantId, userId, providerId)
          if (standing === undefined) return yield* new AuthBindingNotFound()
          yield* db.query((k) =>
            k
              .updateTable('UserAuthBinding')
              .set({ revokedAt: sql<Date>`now()`, revokedBy: as.userId })
              .where('tenantId', '=', tenantId)
              .where('id', '=', standing.id)
              .execute(),
          )
          const endedSessions = yield* deleteUserSessions(tenantId, userId)
          yield* retireChallenges(tenantId, userId, ['change'])
          yield* audit.record(BindingRevoked, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: user.id, label: user.displayName },
            organizationId: user.primaryOrgNodeId!,
            details: { providerId, bindingId: standing.id, endedSessions },
          })
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  }
}
