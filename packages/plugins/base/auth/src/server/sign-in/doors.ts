import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db.ts'

// The ways in as a sign-in meets them: which are open, who they know, and
// whom they let through.

/**
 * The enabled providers of one tenant, in the order a screen shows them:
 * the doors listed in full first, each group in its own order.
 */
export const loginProviders = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select([
        'id',
        'tenantId',
        'code',
        'type',
        'name',
        'config',
        'prominence',
        'recommended',
        'icon',
      ])
      .where('tenantId', '=', tenantId)
      .where('enabled', '=', true)
      .orderBy(sql`prominence = 'primary'`, 'desc')
      .orderBy('sortOrder')
      .orderBy('code')
      .execute(),
  )

/**
 * One public provider code, of the type the route belongs to.
 *
 * The type is part of the predicate so a row belonging to one driver cannot be
 * driven through another driver's route.
 */
export const providerByCode = (tenantId: string, providerCode: string, expectedType: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select(['id', 'tenantId', 'type', 'code', 'version', 'config', 'enabled'])
      .where('tenantId', '=', tenantId)
      .where('code', '=', providerCode)
      .where('type', '=', expectedType)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** one entrance by its id, in service or not */
export const providerById = (tenantId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select(['id', 'tenantId', 'type', 'code', 'version', 'config'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', providerId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** what an entrance finds a person by: a fact of their own, or an account they bound */
export type Named =
  | { readonly by: 'email' | 'businessNo'; readonly value: string }
  | { readonly by: 'subject'; readonly value: string }

/**
 * The living person a proof names at one entrance, with what stands between
 * them and coming in. Whether the entrance is for their kind is left to
 * `doorAdmits`: a sign-in may not tell the two apart, and a trial has to.
 */
export const personNamed = (tenantId: string, providerId: string, named: Named) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .where('u.tenantId', '=', tenantId)
      .where('u.deletedAt', 'is', null)
      .where((eb) =>
        named.by === 'subject'
          ? eb.exists(
              eb
                .selectFrom('UserAuthBinding as b')
                .select('b.id')
                .whereRef('b.tenantId', '=', 'u.tenantId')
                .whereRef('b.userId', '=', 'u.id')
                .where('b.authProviderId', '=', providerId)
                .where('b.subject', '=', named.value)
                .where('b.revokedAt', 'is', null),
            )
          : eb(named.by === 'email' ? 'u.email' : 'u.businessNo', '=', named.value),
      )
      .select(['u.id', 'u.displayName', 'u.businessNo', 'u.enabled', 't.enabled as typeEnabled'])
      .executeTakeFirst(),
  )

/**
 * The living person whose own field holds this value, when the door admits
 * their kind.
 *
 * Deleted people are nobody. Disabled ones are returned: whether an account
 * may still come in is decided by `completeLogin`, which records why not.
 * Whether this kind of person may use this door is the door's own audience,
 * decided here so every driver gets the same answer: a person outside it
 * does not exist as far as the caller can tell.
 */
export const userByField = (
  tenantId: string,
  providerId: string,
  field: 'email' | 'businessNo',
  value: string,
) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .innerJoin('AuthProvider as p', (join) =>
        join.onRef('p.tenantId', '=', 'u.tenantId').on('p.id', '=', providerId),
      )
      .where('u.tenantId', '=', tenantId)
      .where(field === 'email' ? 'u.email' : 'u.businessNo', '=', value)
      .where('u.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('p.audienceMode', '=', 'unrestricted'),
          eb.exists(
            eb
              .selectFrom('AuthProviderUserType as a')
              .select('a.id')
              .whereRef('a.tenantId', '=', 'p.tenantId')
              .whereRef('a.authProviderId', '=', 'p.id')
              .whereRef('a.userTypeId', '=', 't.id'),
          ),
        ]),
      )
      .select('u.id as userId')
      .executeTakeFirst(),
  )

/** one person's live binding to one door */
export const bindingForUser = (tenantId: string, providerId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserAuthBinding')
      .select(['id', 'userId', 'credentialHash', 'credentialTemporary as temporary'])
      .where('tenantId', '=', tenantId)
      .where('authProviderId', '=', providerId)
      .where('userId', '=', userId)
      // a withdrawn binding is history, not a way in
      .where('revokedAt', 'is', null)
      .executeTakeFirst(),
  )

/**
 * The live binding holding an external subject, for a living person the
 * door admits. The subject is the external account's durable id and nothing
 * else: a name or an address the provider reports is never looked up here.
 */
export const bindingBySubject = (tenantId: string, providerId: string, subject: string) =>
  db.query((k) =>
    k
      .selectFrom('UserAuthBinding as b')
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'b.tenantId').onRef('u.id', '=', 'b.userId'),
      )
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .innerJoin('AuthProvider as p', (join) =>
        join.onRef('p.tenantId', '=', 'b.tenantId').onRef('p.id', '=', 'b.authProviderId'),
      )
      .where('b.tenantId', '=', tenantId)
      .where('b.authProviderId', '=', providerId)
      .where('b.subject', '=', subject)
      .where('b.revokedAt', 'is', null)
      .where('u.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('p.audienceMode', '=', 'unrestricted'),
          eb.exists(
            eb
              .selectFrom('AuthProviderUserType as a')
              .select('a.id')
              .whereRef('a.tenantId', '=', 'p.tenantId')
              .whereRef('a.authProviderId', '=', 'p.id')
              .whereRef('a.userTypeId', '=', 't.id'),
          ),
        ]),
      )
      .select(['b.id', 'b.userId', 'b.credentialHash', 'b.credentialTemporary as temporary'])
      .executeTakeFirst(),
  )

/**
 * The binding was just used, and - when the driver learned it - what the
 * account is called over there now: a renamed GitHub account shows its new
 * name the next time its owner signs in, never a stale one forever.
 */
export const touchBinding = (bindingId: string, displayLabel: string | undefined) =>
  db.query((k) =>
    k
      .updateTable('UserAuthBinding')
      .set({
        lastUsedAt: sql<Date>`now()`,
        ...(displayLabel === undefined ? {} : { displayLabel: displayLabel.slice(0, 255) }),
      })
      .where('id', '=', bindingId)
      .execute(),
  )

/** the bind flow this entrance just took up, for exactly this person */
export const consumedBindFlow = (input: {
  tenantId: string
  flowId: string
  providerId: string
  userId: string
  sessionId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('AuthFlow')
        .select('id')
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.flowId)
        .where('authProviderId', '=', input.providerId)
        .where('purpose', '=', 'bind')
        .where('userId', '=', input.userId)
        .where('sessionId', '=', input.sessionId)
        .where('consumedAt', 'is not', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * The tenant's row, shared with every other sign-in and taken first, the way
 * an administrator's write takes it: a sign-in that meets one queues behind
 * it and then reads what it committed, instead of each holding what the
 * other waits for.
 */
export const shareTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('shared'))
      .where('id', '=', tenantId)
      .forKeyShare()
      .execute(),
  )

/**
 * The entrance, if it still serves, held until the session being opened
 * through it is written: taking it out of service or narrowing who it admits
 * updates this row, so neither can land between this read and the commit.
 */
export const holdServingDoor = (tenantId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select('id')
      .where('tenantId', '=', tenantId)
      .where('id', '=', providerId)
      .where('enabled', '=', true)
      .where('deletedAt', 'is', null)
      .forShare()
      .executeTakeFirst(),
  )

/** whether the entrance admits the person's kind as both stand now */
export const doorAdmits = (tenantId: string, providerId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User as u')
        .select('u.id')
        .where('u.tenantId', '=', tenantId)
        .where('u.id', '=', userId)
        .where((eb) =>
          eb.or([
            eb.exists(
              eb
                .selectFrom('AuthProvider as p')
                .select('p.id')
                .whereRef('p.tenantId', '=', 'u.tenantId')
                .where('p.id', '=', providerId)
                .where('p.audienceMode', '=', 'unrestricted'),
            ),
            eb.exists(
              eb
                .selectFrom('AuthProviderUserType as a')
                .select('a.id')
                .whereRef('a.tenantId', '=', 'u.tenantId')
                .where('a.authProviderId', '=', providerId)
                .whereRef('a.userTypeId', '=', 'u.userTypeId'),
            ),
          ]),
        )
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** the entrance, if it still serves */
export const servingDoor = (tenantId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select('id')
      .where('tenantId', '=', tenantId)
      .where('id', '=', providerId)
      .where('enabled', '=', true)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** The binding proved before a potentially slow password or upstream check. */
export const currentProofBinding = (input: {
  tenantId: string
  providerId: string
  userId: string
  bindingId: string
}) =>
  db.query((k) =>
    k
      .selectFrom('UserAuthBinding')
      .select(['credentialHash', 'credentialTemporary as temporary'])
      .where('tenantId', '=', input.tenantId)
      .where('authProviderId', '=', input.providerId)
      .where('userId', '=', input.userId)
      .where('id', '=', input.bindingId)
      .where('revokedAt', 'is', null)
      .executeTakeFirst(),
  )

/**
 * The person a bind is for, whether they may still use this entrance, and
 * whether they already have an account bound at it.
 */
export const emailOf = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .select('email')
        .where('tenantId', '=', tenantId)
        .where('id', '=', userId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.email ?? null))

export const bindablePerson = (tenantId: string, userId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .select((eb) => [
        'u.id',
        'u.displayName',
        'u.primaryOrgNodeId',
        eb.and([eb('u.enabled', '=', true), eb('t.enabled', '=', true)]).as('usable'),
        eb
          .or([
            eb.exists(
              eb
                .selectFrom('AuthProvider as p')
                .select('p.id')
                .whereRef('p.tenantId', '=', 'u.tenantId')
                .where('p.id', '=', providerId)
                .where('p.audienceMode', '=', 'unrestricted'),
            ),
            eb.exists(
              eb
                .selectFrom('AuthProviderUserType as a')
                .select('a.id')
                .whereRef('a.tenantId', '=', 'u.tenantId')
                .where('a.authProviderId', '=', providerId)
                .whereRef('a.userTypeId', '=', 't.id'),
            ),
          ])
          .as('admits'),
        eb
          .exists(
            eb
              .selectFrom('UserAuthBinding as b')
              .select('b.id')
              .whereRef('b.tenantId', '=', 'u.tenantId')
              .whereRef('b.userId', '=', 'u.id')
              .where('b.authProviderId', '=', providerId)
              .where('b.revokedAt', 'is', null),
          )
          .as('bound'),
      ])
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .where('u.deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** whoever holds this account at this entrance now */
export const subjectHeld = (tenantId: string, providerId: string, subject: string) =>
  db
    .query((k) =>
      k
        .selectFrom('UserAuthBinding')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('authProviderId', '=', providerId)
        .where('subject', '=', subject)
        .where('revokedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** how the door was addressed when the attempt happened, for the record's snapshot */
export const providerSnapshot = (tenantId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select(['type', 'code'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', providerId)
      .executeTakeFirst(),
  )
