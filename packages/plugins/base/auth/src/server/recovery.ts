import { Effect, Layer } from 'effect'
import { Assembled } from '@qualy/api-kit/assembled'
import { LoginDrivers, type LoginDriver } from '@qualy/auth-contract/login'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import { SYSTEM_ACCOUNT_USER_TYPE } from '../constants.ts'
import { db } from './db.ts'
import { makeReadiness, type Readiness, type ReadinessSubject } from './readiness.ts'
import type { PublicOriginResolver } from './public-origin.ts'
import { liveTenants } from './tenancy.ts'

// How a tenant gets back in when every other way has failed.
//
// Every tenant has a system account, provisioned with the tenant, and it
// always keeps one working way in of its own: the platform's password door,
// with an email to sign in by and a password bound to it. Ordinary provider
// administration may reshape every other door, but not so that this one
// closes - that is the whole of the rule, and it is asked of the state being
// committed, after the write.
//
// "At least one administrator exists" is a separate question, rbac's, and it
// does not try to answer "and they can sign in": whether a door lets somebody
// in depends on the door's driver (a password, an external account, a
// business number), which only this plugin knows about.

/**
 * The kinds of door a recovery account signs in through: provisioned by the
 * platform, finding people by their email, with a credential an
 * administrator may set.
 */
export const recoveryDoorTypes = (drivers: readonly { driver: LoginDriver }[]): string[] =>
  drivers.flatMap(({ driver }) =>
    driver.provisioning.mode === 'system-singleton' &&
    driver.resolution.mode === 'user-field' &&
    driver.resolution.field === 'email' &&
    driver.binding?.mode === 'managed'
      ? [driver.type]
      : [],
  )

/**
 * Whether the tenant's system account can sign in through its own door right
 * now: an enabled account of the enabled system type, with an email, bound
 * by a live credential to a platform door of a kind this assembly serves,
 * which is in service, admits the system type and is ready by the same
 * judgment every other door is held to.
 */
export const recoveryChannelIntact = (
  tenantId: string,
  doorTypes: readonly string[],
  readiness: (door: ReadinessSubject) => Effect.Effect<Readiness>,
) =>
  Effect.gen(function* () {
    if (doorTypes.length === 0) return false
    const doors = yield* db.query((k) =>
      k
        .selectFrom('User as u')
        .innerJoin('UserType as t', (join) =>
          join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
        )
        .innerJoin('UserAuthBinding as b', (join) =>
          join.onRef('b.tenantId', '=', 'u.tenantId').onRef('b.userId', '=', 'u.id'),
        )
        .innerJoin('AuthProvider as p', (join) =>
          join.onRef('p.tenantId', '=', 'b.tenantId').onRef('p.id', '=', 'b.authProviderId'),
        )
        .select(['p.id', 'p.tenantId', 'p.type', 'p.config'])
        .where('u.tenantId', '=', tenantId)
        .where('t.code', '=', SYSTEM_ACCOUNT_USER_TYPE)
        .where('t.isSystem', '=', true)
        .where('t.enabled', '=', true)
        .where('u.enabled', '=', true)
        .where('u.deletedAt', 'is', null)
        .where('u.email', 'is not', null)
        .where('b.revokedAt', 'is', null)
        .where('b.credentialHash', 'is not', null)
        .where('p.isSystem', '=', true)
        .where('p.enabled', '=', true)
        .where('p.deletedAt', 'is', null)
        .where('p.type', 'in', [...doorTypes])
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
        .execute(),
    )
    for (const door of doors) {
      if ((yield* readiness(door)).ready) return true
    }
    return false
  })

/**
 * Looked at once, before the port binds.
 *
 * An institution whose own account cannot sign in - it never set a password,
 * lost its address, or its door is out of service - has nobody who could put
 * anything right in it. That is one institution's trouble: it is named, with
 * what to run, and the others are served. A deployment with no institution yet
 * is served too, since that is how the first is made: by a command beside it.
 */
export const recoveryBootCheck: Layer.Layer<
  never,
  never,
  Orm | LoginDrivers | Secrets | PublicOriginResolver | Assembled
> = Layer.effectDiscard(
  Effect.gen(function* () {
    const assembled = yield* Assembled
    const drivers = yield* LoginDrivers
    const readiness = yield* makeReadiness
    const withDb = yield* withDatabase
    yield* assembled.register({
      name: 'auth/recovery-channel',
      run: withDb(
        Effect.gen(function* () {
          const doorTypes = recoveryDoorTypes(yield* drivers.all)
          const live = yield* liveTenants().pipe(Effect.orDie)
          if (live.length === 0)
            return yield* Effect.logInfo(
              'no institution is open to anybody yet; `qualy tenant create` makes one, and `qualy tenant enable` opens it',
            )
          for (const { id, slug } of live) {
            if (yield* recoveryChannelIntact(id, doorTypes, readiness).pipe(Effect.orDie)) continue
            yield* Effect.logWarning(
              `the system account of ${slug} cannot sign in: it has no password yet, or its way in ` +
                `is out of service; \`qualy tenant admin ${slug}\` gives a link to set one`,
            ).pipe(Effect.annotateLogs({ tenant: slug }))
          }
        }),
      ),
    })
  }),
)
