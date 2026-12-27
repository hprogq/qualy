import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db.ts'
import { NO_TYPE } from './rows.ts'

// The ways somebody gets in, and what is open under each of them.

/**
 * When this person last signed in, through any door.
 *
 * Read from the sign-in record rather than from bindings: a door that goes
 * by a fact the person already has (a business number) keeps no binding at
 * all, and the record is the one place every way in writes to.
 */
export const lastSignInOf = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('SignInEvent')
        .select((eb) => eb.fn.max('occurredAt').as('at'))
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .where('outcome', '=', 'success')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.at ?? null))

/**
 * Every entrance of the tenant as it stands for one person: whether it lets
 * their kind through, and the live binding when there is one.
 *
 * Every entrance rather than only the bound ones, because the question this
 * answers is "how could they get in", and an entrance with nothing bound is
 * half of the answer. The credential is never selected.
 */
export const entrancesOf = (tenantId: string, userId: string, userTypeId: string | null) =>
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
        'p.id as providerId',
        'p.code',
        'p.name',
        'p.type',
        'p.icon',
        'p.enabled',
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
        eb
          .or([
            eb('p.audienceMode', '=', 'unrestricted'),
            eb.exists(
              eb
                .selectFrom('AuthProviderUserType as a')
                .select('a.id')
                .whereRef('a.tenantId', '=', 'p.tenantId')
                .whereRef('a.authProviderId', '=', 'p.id')
                .where('a.userTypeId', '=', userTypeId ?? NO_TYPE),
            ),
          ])
          .as('admits'),
      ])
      .where('p.tenantId', '=', tenantId)
      // a door taken out of service for good is history, not a way in
      .where('p.deletedAt', 'is', null)
      .orderBy('p.sortOrder')
      .orderBy('p.name')
      .execute(),
  )

/** the door a binding is written against; its kind names the driver that knows how */
export const providerGuard = (tenantId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select(['id', 'type', 'enabled'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', providerId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/**
 * Whether the person proves themselves with a credential at a door of one
 * of these kinds - the doors that find people by the field being changed.
 */
export const credentialAtDoorsOf = (tenantId: string, userId: string, types: readonly string[]) =>
  db
    .query((k) =>
      types.length === 0
        ? Promise.resolve(undefined)
        : k
            .selectFrom('UserAuthBinding as b')
            .innerJoin('AuthProvider as p', (join) =>
              join.onRef('p.tenantId', '=', 'b.tenantId').onRef('p.id', '=', 'b.authProviderId'),
            )
            .select('b.id')
            .where('b.tenantId', '=', tenantId)
            .where('b.userId', '=', userId)
            .where('b.revokedAt', 'is', null)
            .where('b.credentialHash', 'is not', null)
            .where('p.type', 'in', [...types])
            .where('p.deletedAt', 'is', null)
            .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const liveBinding = (tenantId: string, userId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserAuthBinding')
      .select(['id'])
      .where('tenantId', '=', tenantId)
      .where('userId', '=', userId)
      .where('authProviderId', '=', providerId)
      .where('revokedAt', 'is', null)
      .executeTakeFirst(),
  )

/** withdraws every live way in, attributed to whoever deleted the person */
export const revokeUserBindings = (tenantId: string, userId: string, actorId: string) =>
  db
    .query((k) =>
      k
        .updateTable('UserAuthBinding')
        .set({ revokedAt: sql<Date>`now()`, revokedBy: actorId })
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .where('revokedAt', 'is', null)
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((found) => found.length))

/** the sessions one person opened at doors of these kinds, and no others */
export const deleteSessionsAtDoors = (tenantId: string, userId: string, types: readonly string[]) =>
  db
    .query((k) =>
      types.length === 0
        ? Promise.resolve([])
        : k
            .deleteFrom('Session')
            .where('tenantId', '=', tenantId)
            .where('userId', '=', userId)
            .where('authProviderId', 'in', (eb) =>
              eb
                .selectFrom('AuthProvider')
                .select('id')
                .where('tenantId', '=', tenantId)
                .where('type', 'in', [...types]),
            )
            .returning('id')
            .execute(),
    )
    .pipe(Effect.map((found) => found.length))

/** a disabled user loses access now, not when their session happens to expire */
export const deleteSessionsOf = (tenantId: string, userIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .deleteFrom('Session')
        .where('tenantId', '=', tenantId)
        .where('userId', '=', sql<string>`any(${[...userIds]}::uuid[])`)
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((found) => found.length))

export const deleteUserSessions = (tenantId: string, userId: string) =>
  deleteSessionsOf(tenantId, [userId])

/** how many sessions these people are signed in by now */
export const sessionsOf = (tenantId: string, userIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('Session')
        .select((eb) => eb.cast<number>(eb.fn.countAll(), 'integer').as('many'))
        .where('tenantId', '=', tenantId)
        .where('userId', '=', sql<string>`any(${[...userIds]}::uuid[])`)
        .where('expiresAt', '>', sql<Date>`now()`)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => many))
