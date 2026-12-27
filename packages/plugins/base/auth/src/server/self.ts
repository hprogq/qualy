import { Effect } from 'effect'
import { sql } from 'kysely'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { Audit } from '@qualy/audit-contract/effect'
import { LoginDrivers, type LoginDriver } from '@qualy/auth-contract/login'
import type { Principal } from '@qualy/rbac-contract'
import { BindingRevoked } from '../actions.ts'
import { actorOf } from './audit-actor.ts'
import { db, lockTenant } from './db.ts'
import {
  AuthBindingNotFound,
  AuthBindingUnsupported,
  AuthLastWayIn,
  UserNotFound,
} from './errors.ts'
import { configOf, makeReadiness } from './readiness.ts'
import { provesPresence, reauthenticatedUntil } from './reauthentication.ts'
import { sameOriginPath } from './same-origin.ts'
import { lineageOf } from './sign-in/sessions.ts'
import { makeDemoGuard } from './demo-guard.ts'
import { preferredLocaleOf } from './locale.ts'
import { iconOf } from './login-icons.ts'
import { retireChallenges } from './email-flows/challenges.ts'

// The signed-in person's own account, as they read it.
//
// Nothing here takes a person as an argument: who is asked about is the
// principal, always. That is the whole difference from the administrative
// reads beside it - the same facts, no authority to check, and no way to name
// anybody else.

const NO_TYPE = '00000000-0000-0000-0000-000000000000'

/** the reader, with what they are called, filed as and placed at */
const selfRow = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
      )
      .select([
        'u.id',
        'u.displayName',
        'u.businessNo',
        'u.email',
        'u.emailVerifiedAt',
        'u.userTypeId',
        't.name as userTypeName',
        't.isSystem',
        'n.id as unitId',
        'n.name as unitName',
        'n.path as unitPath',
      ])
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .where('u.deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/**
 * Every entrance in service that lets the reader's kind of person through,
 * with their live binding at it when there is one. The credential is never
 * selected, only whether there is one.
 */
export const doorsOf = (tenantId: string, userId: string, userTypeId: string | null) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider as p')
      .leftJoin('UserAuthBinding as b', (join) =>
        join
          .onRef('b.tenantId', '=', 'p.tenantId')
          .onRef('b.authProviderId', '=', 'p.id')
          .on('b.userId', '=', userId)
          .on('b.revokedAt', 'is', null),
      )
      .select((eb) => [
        'p.id',
        'p.tenantId',
        'p.code',
        'p.name',
        'p.type',
        'p.icon',
        'p.config',
        'b.id as bindingId',
        'b.subject',
        'b.displayLabel',
        'b.boundAt',
        'b.lastUsedAt',
        eb('b.credentialHash', 'is not', null).as('hasCredential'),
        'b.credentialTemporary',
        eb
          .selectFrom('SignInEvent as e')
          .select((e) => e.fn.max('e.occurredAt').as('at'))
          .whereRef('e.tenantId', '=', 'p.tenantId')
          .whereRef('e.providerId', '=', 'p.id')
          .where('e.userId', '=', userId)
          .where('e.outcome', '=', 'success')
          // through the account bound here now: a sign-in with an account
          // since let go is not a sign-in this way any more. A door that
          // binds nothing records none, and compares null to null
          .whereRef('e.bindingId', 'is not distinct from', 'b.id')
          .as('lastSignInAt'),
      ])
      .where('p.tenantId', '=', tenantId)
      .where('p.enabled', '=', true)
      .where('p.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('p.audienceMode', '=', 'unrestricted'),
          eb.exists(
            eb
              .selectFrom('AuthProviderUserType as a')
              .select('a.id')
              .whereRef('a.tenantId', '=', 'p.tenantId')
              .whereRef('a.authProviderId', '=', 'p.id')
              .where('a.userTypeId', '=', userTypeId ?? NO_TYPE),
          ),
        ]),
      )
      .orderBy('p.sortOrder')
      .orderBy('p.name')
      .execute(),
  )

type Door = Effect.Success<ReturnType<typeof doorsOf>>[number]

/**
 * Whether a door would let this person in as things stand.
 *
 * A door that finds people by a field of theirs needs them to have it, and a
 * managed one a credential besides; a door that finds them by an account they
 * bound needs the binding. Only asked of doors in service that admit them.
 */
const opens = (
  driver: LoginDriver,
  door: Pick<Door, 'bindingId' | 'hasCredential'>,
  person: { readonly email: string | null; readonly businessNo: string | null },
) => {
  if (driver.resolution.mode === 'binding-subject') return door.bindingId !== null
  const field = driver.resolution.field === 'email' ? person.email : person.businessNo
  if (field === null) return false
  return driver.binding?.mode === 'managed' ? door.hasCredential === true : true
}

export const make = Effect.fn('Iam.self.make')(function* () {
  const audit = yield* Audit
  const guardDemo = yield* makeDemoGuard
  const drivers = yield* LoginDrivers
  const readiness = yield* makeReadiness
  const withDb = yield* withDatabase

  /** the doors that are really open to the reader, each with its driver */
  const serving = Effect.fn('Iam.self.serving')(function* (
    tenantId: string,
    userId: string,
    userTypeId: string | null,
  ) {
    const doors = yield* doorsOf(tenantId, userId, userTypeId)
    const found: { door: Door; driver: LoginDriver }[] = []
    for (const door of doors) {
      const driver = (yield* drivers.forType(door.type))?.driver
      if (driver === undefined) continue
      if (!(yield* readiness(door)).ready) continue
      found.push({ door, driver })
    }
    return found
  })

  const requireSelf = Effect.fn('Iam.self.require')(function* (principal: Principal) {
    const row = yield* selfRow(principal.tenantId, principal.userId)
    if (row === undefined) return yield* new UserNotFound()
    return row
  })

  /** the password way in open to the reader, with whether they hold one there */
  const passwordDoorAmong = (found: readonly { door: Door; driver: LoginDriver }[]) =>
    found.find(
      ({ driver }) =>
        driver.binding?.mode === 'managed' &&
        driver.resolution.mode === 'user-field' &&
        driver.resolution.field === 'email',
    )

  return {
    /** who the reader is, as the product has them on file */
    profile: Effect.fn('Iam.self.profile')(function* (principal: Principal) {
      const { row, found, preferredLocale } = yield* withDb(
        Effect.gen(function* () {
          const row = yield* requireSelf(principal)
          return {
            row,
            found: yield* serving(principal.tenantId, principal.userId, row.userTypeId),
            preferredLocale: yield* preferredLocaleOf(principal.tenantId, principal.userId),
          }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      // the password way in open to them, if any, and whether they hold one there
      const passwordDoor = passwordDoorAmong(found)
      return {
        passwordStatus:
          passwordDoor === undefined
            ? ('unavailable' as const)
            : passwordDoor.door.hasCredential === true
              ? ('set' as const)
              : ('unset' as const),
        id: row.id,
        displayName: row.displayName,
        businessNo: row.businessNo,
        email: row.email,
        emailVerified: row.emailVerifiedAt !== null,
        preferredLocale: preferredLocale ?? null,
        // joined on, so it is there
        userType: { id: row.userTypeId!, name: row.userTypeName },
        unit: row.unitId === null ? null : { id: row.unitId, name: row.unitName! },
        // where that unit stands, root first and the unit itself last
        unitLineage:
          row.unitPath === null
            ? []
            : (yield* withDb(lineageOf(principal.tenantId, row.unitPath)).pipe(Effect.orDie)).map(
                ({ id, name, typeName }) => ({ id, name, typeName }),
              ),
      }
    }),

    /**
     * How the reader can sign in: every door open to them, how it finds
     * them, what they have bound there, and whether they may let it go.
     */
    entrances: Effect.fn('Iam.self.entrances')(function* (principal: Principal) {
      return yield* withDb(
        Effect.gen(function* () {
          const row = yield* requireSelf(principal)
          const found = yield* serving(principal.tenantId, principal.userId, row.userTypeId)
          const usable = found.filter(({ door, driver }) => opens(driver, door, row))
          // the account the session in hand signed in through, if it was one
          const inHand = yield* db.query((k) =>
            k
              .selectFrom('Session')
              .select('authBindingId')
              .where('tenantId', '=', principal.tenantId)
              .where('id', '=', principal.sessionId)
              .executeTakeFirst(),
          )
          return found.map(({ door, driver }) => ({
            providerId: door.id,
            code: door.code,
            name: door.name,
            type: door.type,
            icon: iconOf(door.icon, driver.icon),
            resolution: driver.resolution,
            binding: driver.binding ?? null,
            lastSignInAt: door.lastSignInAt,
            bound:
              door.bindingId === null
                ? null
                : {
                    id: door.bindingId,
                    subject: door.subject,
                    displayLabel: door.displayLabel,
                    boundAt: door.boundAt!,
                    lastUsedAt: door.lastUsedAt,
                    hasCredential: door.hasCredential === true,
                    temporary: door.credentialTemporary === true,
                  },
            // letting it go ends the session this is asked from
            thisSession: door.bindingId !== null && inHand?.authBindingId === door.bindingId,
            // where to begin binding one, for a door that binds and has none
            bindHref:
              driver.binding?.mode === 'self' &&
              driver.binding.start !== undefined &&
              door.bindingId === null
                ? (sameOriginPath(driver.binding.start({ code: door.code })) ?? null)
                : null,
            // only an account the person bound is theirs to let go, and not
            // while it is the one way they have left; the system account too,
            // since its way back is the password, which is never one of these
            unbindable:
              driver.binding?.mode === 'self' &&
              door.bindingId !== null &&
              usable.some((other) => other.door.id !== door.id),
          }))
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    /**
     * How the reader shows it is them before a change that asks for it, and
     * until when the session in hand already has.
     *
     * The way follows from what the account has, in this order: the
     * password; a code to the address they proved; signing in again through
     * a way in that asks for their credentials every time. None of those is
     * `unavailable`, and such an account's ways in are changed by somebody
     * who administers it.
     */
    reauthentication: Effect.fn('Iam.self.reauthentication')(function* (principal: Principal) {
      return yield* withDb(
        Effect.gen(function* () {
          const row = yield* requireSelf(principal)
          const found = yield* serving(principal.tenantId, principal.userId, row.userTypeId)
          const until = yield* reauthenticatedUntil(principal.tenantId, principal.sessionId)
          const again = found.flatMap(({ door, driver }) => {
            if (!opens(driver, door, row)) return []
            if (!provesPresence(driver, configOf(door.config))) return []
            // A reauthentication route must bind the initiating identity;
            // an ordinary sign-in route can authenticate a different person.
            const declared = driver.reauthenticate?.({ code: door.code })
            if (declared === undefined) return []
            const href = sameOriginPath(declared)
            return href === undefined
              ? []
              : [{ providerId: door.id, name: door.name, type: door.type, href }]
          })
          const method =
            passwordDoorAmong(found)?.door.hasCredential === true
              ? ('password' as const)
              : row.email !== null && row.emailVerifiedAt !== null
                ? ('email' as const)
                : again.length > 0
                  ? ('sign-in' as const)
                  : ('unavailable' as const)
          return {
            method,
            until: until ?? null,
            entrances: method === 'sign-in' ? again : [],
          }
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    /**
     * Lets go of an account the reader bound, and ends every session that
     * signed in through it - the current one too, when it did.
     *
     * Checked on the state the removal leaves, in the same locked transaction:
     * the reader must still have a way in. Answers whether the current
     * session was among those ended, so the screen knows to leave.
     */
    unbind: Effect.fn('Iam.self.unbind')(function* (principal: Principal, providerId: string) {
      yield* guardDemo(principal.tenantId, principal.userId)
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* lockTenant(principal.tenantId)
            const row = yield* requireSelf(principal)
            const found = yield* serving(principal.tenantId, principal.userId, row.userTypeId)
            const target = (yield* doorsOf(
              principal.tenantId,
              principal.userId,
              row.userTypeId,
            )).find((door) => door.id === providerId)
            const driver =
              target === undefined ? undefined : (yield* drivers.forType(target.type))?.driver
            if (target === undefined || target.bindingId === null) {
              return yield* new AuthBindingNotFound()
            }
            if (driver?.binding?.mode !== 'self') return yield* new AuthBindingUnsupported()
            const bindingId = target.bindingId
            yield* db.query((k) =>
              k
                .updateTable('UserAuthBinding')
                .set({ revokedAt: sql<Date>`now()`, revokedBy: principal.userId })
                .where('tenantId', '=', principal.tenantId)
                .where('id', '=', bindingId)
                .execute(),
            )
            // the state the removal leaves: the door let go no longer counts,
            // and nothing about the others moved under the tenant lock
            const left = found.filter(
              ({ door, driver: other }) => door.id !== providerId && opens(other, door, row),
            )
            if (left.length === 0) return yield* new AuthLastWayIn()
            const ended = yield* db.query((k) =>
              k
                .deleteFrom('Session')
                .where('tenantId', '=', principal.tenantId)
                .where('userId', '=', principal.userId)
                .where('authBindingId', '=', bindingId)
                .returning('id')
                .execute(),
            )
            // A pending address change must not survive the access withdrawn
            // here, just as it cannot survive ending that session directly.
            yield* retireChallenges(principal.tenantId, principal.userId, ['change'])
            yield* audit.record(BindingRevoked, {
              tenantId: principal.tenantId,
              actor: yield* actorOf(principal.tenantId, principal),
              target: { id: row.id, label: row.displayName },
              ...(row.unitId === null ? {} : { organizationId: row.unitId }),
              details: { providerId, bindingId, endedSessions: ended.length },
            })
            return { signedOut: ended.some((session) => session.id === principal.sessionId) }
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  }
})
