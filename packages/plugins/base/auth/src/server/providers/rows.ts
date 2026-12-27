import { Effect } from 'effect'
import { sql } from 'kysely'
import type { LoginProminence } from '@qualy/auth-contract/login'
import { db } from '../db.ts'
import { getsIn, type WayIn } from '../ways-in.ts'

// The ways in as they are stored, and what is open through each of them.

export type AudiencePolicy =
  | { readonly mode: 'unrestricted' }
  | { readonly mode: 'allow-list'; readonly userTypeIds: readonly string[] }

export const providerRows = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider as p')
      .where('p.tenantId', '=', tenantId)
      .select((eb) => [
        'p.id',
        'p.tenantId',
        'p.code',
        'p.type',
        'p.name',
        'p.config',
        'p.enabled',
        'p.isSystem',
        'p.sortOrder',
        'p.recommended',
        'p.icon',
        'p.createdAt',
        eb.ref('p.prominence').$castTo<LoginProminence>().as('prominence'),
        'p.version',
        eb.ref('p.audienceMode').$castTo<'unrestricted' | 'allow-list'>().as('audienceMode'),
        eb.fn
          .coalesce(
            eb
              .selectFrom('AuthProviderUserType as a')
              .select((agg) =>
                agg.fn
                  .agg<string[]>('array_agg', [agg.cast('a.userTypeId', 'text')])
                  .orderBy('a.userTypeId')
                  .as('ids'),
              )
              .whereRef('a.tenantId', '=', 'p.tenantId')
              .whereRef('a.authProviderId', '=', 'p.id'),
            sql<string[]>`'{}'::text[]`,
          )
          .as('userTypeIds'),
      ])
      // a door taken out of service for good is history, not a door
      .where('p.deletedAt', 'is', null)
      // the order of the sign-in page: the doors listed in full, then the rest
      .orderBy((eb) => eb('p.prominence', '=', 'primary'), 'desc')
      .orderBy('p.sortOrder')
      .orderBy('p.code')
      .execute(),
  )

export const oneProvider = (tenantId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('AuthProvider')
      .select([
        'id',
        'tenantId',
        'code',
        'name',
        'version',
        'type',
        'config',
        'enabled',
        'isSystem',
      ])
      .where('tenantId', '=', tenantId)
      .where('id', '=', providerId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** every kind of person of the tenant by what it is called, in the order they are listed */
export const userTypeNames = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('UserType')
        .select(['id', 'name'])
        .where('tenantId', '=', tenantId)
        .orderBy('sortOrder')
        .orderBy('code')
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

/** whom a door takes, as it stands */
export const audienceOf = (tenantId: string, providerId: string) =>
  Effect.gen(function* () {
    const { audienceMode } = yield* db.query((k) =>
      k
        .selectFrom('AuthProvider')
        .select('audienceMode')
        .where('tenantId', '=', tenantId)
        .where('id', '=', providerId)
        .executeTakeFirstOrThrow(),
    )
    if (audienceMode === 'unrestricted') return { mode: 'unrestricted' } as AudiencePolicy
    const rows = yield* db.query((k) =>
      k
        .selectFrom('AuthProviderUserType')
        .select('userTypeId')
        .where('tenantId', '=', tenantId)
        .where('authProviderId', '=', providerId)
        .execute(),
    )
    return { mode: 'allow-list', userTypeIds: rows.map((row) => row.userTypeId) } as AudiencePolicy
  })

/** the tenant's name for itself, which a public address is resolved for */
export const tenantSlug = (tenantId: string) =>
  db
    .query((k) =>
      k.selectFrom('Tenant').select('slug').where('id', '=', tenantId).executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.slug))

/** whether anybody has ever bound an account through the door, withdrawn or not */
export const everBound = (tenantId: string, providerId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('UserAuthBinding')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('authProviderId', '=', providerId)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether anybody has ever come in through the door.
 *
 * Asked under the tenant's lock: a sign-in writes its session behind that
 * lock, so one that committed while the save waited is seen here. The
 * door's own successes have an index to themselves, so a door nobody has
 * come in through yet is an empty lookup rather than a walk through the
 * tenant's whole sign-in history.
 */
export const everSignedIn = (tenantId: string, providerId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('SignInEvent')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('providerId', '=', providerId)
        .where('outcome', '=', 'success')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** what deleting the door would take down with it */
export const usageOf = (tenantId: string, providerId: string) =>
  db
    .query((k) =>
      k
        .selectNoFrom((eb) => [
          eb
            .selectFrom('UserAuthBinding')
            .select(sql<number>`count(*)::int`.as('count'))
            .where('tenantId', '=', tenantId)
            .where('authProviderId', '=', providerId)
            .where('revokedAt', 'is', null)
            .as('bindings'),
          eb
            .selectFrom('Session')
            .select(sql<number>`count(*)::int`.as('count'))
            .where('tenantId', '=', tenantId)
            .where('authProviderId', '=', providerId)
            .where('expiresAt', '>', sql<Date>`now()`)
            .as('sessions'),
        ])
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.map((row) => ({
        bindings: Number(row.bindings ?? 0),
        sessions: Number(row.sessions ?? 0),
      })),
    )

/**
 * How many people in service could come in through this door and through no
 * other: who would be shut out were it to close.
 */
export const peopleWithNoOtherWay = (
  tenantId: string,
  providerId: string,
  ways: readonly WayIn[],
) =>
  db
    .query((k) =>
      k
        .selectFrom('User as u')
        .where('u.tenantId', '=', tenantId)
        .where('u.deletedAt', 'is', null)
        .where('u.enabled', '=', true)
        .where((eb) => {
          const person = {
            id: eb.ref('u.id'),
            tenantId: eb.ref('u.tenantId'),
            userTypeId: eb.ref('u.userTypeId'),
            email: eb.ref('u.email'),
            businessNo: eb.ref('u.businessNo'),
            enabled: eb.ref('u.enabled'),
          }
          const [here, elsewhere] = [
            ways.filter((way) => way.id === providerId),
            ways.filter((way) => way.id !== providerId),
          ]
          return sql<boolean>`(${getsIn(person, here)} and not ${getsIn(person, elsewhere)})`
        })
        .select(sql<number>`count(*)::int`.as('people'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.people))

/**
 * The live sessions the door opened, by the type of whoever holds them: what
 * narrowing its audience would end, for the screen to say before it does.
 */
export const sessionsByUserType = (tenantId: string, providerId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Session as s')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 's.tenantId').onRef('u.id', '=', 's.userId'),
        )
        .select(['u.userTypeId', sql<number>`count(*)::int`.as('sessions')])
        .where('s.tenantId', '=', tenantId)
        .where('s.authProviderId', '=', providerId)
        .where('s.expiresAt', '>', sql<Date>`now()`)
        .groupBy('u.userTypeId')
        .orderBy('u.userTypeId')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.flatMap((row) =>
          row.userTypeId === null
            ? []
            : [{ userTypeId: row.userTypeId, sessions: Number(row.sessions) }],
        ),
      ),
    )

/**
 * Ends the sessions the door opened: all of them, or only those of people
 * whose type is not among the ones it still admits. How many ended.
 */
export const endSessionsThrough = (
  tenantId: string,
  providerId: string,
  admitted?: readonly string[],
) =>
  db
    .query((k) => {
      let query = k
        .deleteFrom('Session')
        .where('tenantId', '=', tenantId)
        .where('authProviderId', '=', providerId)
      if (admitted !== undefined) {
        query = query.where('userId', 'in', (eb) => {
          let people = eb.selectFrom('User').select('id').where('tenantId', '=', tenantId)
          if (admitted.length > 0) people = people.where('userTypeId', 'not in', [...admitted])
          return people
        })
      }
      return query.returning('id').execute()
    })
    .pipe(Effect.map((rows) => rows.length))

export const replaceAudience = (
  tenantId: string,
  providerId: string,
  mode: 'unrestricted' | 'allow-list',
  userTypeIds: readonly string[],
) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      k
        .deleteFrom('AuthProviderUserType')
        .where('tenantId', '=', tenantId)
        .where('authProviderId', '=', providerId)
        .execute(),
    )
    if (userTypeIds.length > 0) {
      yield* db.query((k) =>
        k
          .insertInto('AuthProviderUserType')
          .values(
            userTypeIds.map((userTypeId) => ({ tenantId, authProviderId: providerId, userTypeId })),
          )
          .execute(),
      )
    }
    yield* db.query((k) =>
      k
        .updateTable('AuthProvider')
        .set((eb) => ({
          audienceMode: mode,
          version: eb('version', '+', 1),
          updatedAt: sql<Date>`now()`,
        }))
        .where('tenantId', '=', tenantId)
        .where('id', '=', providerId)
        .execute(),
    )
  })

/**
 * A value bound as jsonb.
 *
 * The column's own type would convert a value handed to the builder, so a
 * string went in as a json string and came back as one: the settings read as
 * empty while the row plainly held them.
 */
export const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`
