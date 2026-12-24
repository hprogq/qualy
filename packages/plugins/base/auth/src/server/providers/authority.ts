import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockTenant } from '../db.ts'
import {
  ProviderConfigIncomplete,
  ProviderKindUnavailable,
  ProviderNotFound,
  ProviderVersionConflict,
  RecoveryChannelRequired,
} from '../errors.ts'
import type { ReadinessGap } from '../readiness.ts'
import { recoveryChannelIntact, recoveryDoorTypes } from '../recovery.ts'
import type { ProvidersDeps } from './deps.ts'
import { oneProvider } from './rows.ts'

// Who may arrange the ways in, who may configure them, and what has to hold
// of the state a write leaves behind.

/** one thing an entrance lacks, the same as another */
const sameGap = (left: ReadinessGap, right: ReadinessGap) =>
  left.kind === right.kind &&
  ('key' in left ? left.key : undefined) === ('key' in right ? right.key : undefined)

/** a door's name, place, look, audience and whether it is in service */
export const MANAGE = 'auth.provider.manage'

/**
 * Adding a door, and what it believes: its server, client, secrets and how
 * it reads a person from an answer. Apart from arranging doors, because it
 * decides who can sign in as whom.
 */
export const TRUST = 'auth.provider.trust.manage'

type ProviderPermission = typeof MANAGE | typeof TRUST

export const makeProvidersAuthority = (deps: ProvidersDeps) => {
  const { rbac, withDb, drivers, readiness } = deps

  /**
   * Whether the tenant can still recover itself on the state being
   * committed: asked after every write that could close its door.
   */
  const recoveryRemains = Effect.fn('Iam.providers.recoveryRemains')(function* (tenantId: string) {
    const doorTypes = recoveryDoorTypes(yield* drivers.all)
    if (!(yield* recoveryChannelIntact(tenantId, doorTypes, readiness))) {
      return yield* new RecoveryChannelRequired()
    }
  })

  /**
   * One write under the tenant's lock, with the permissions it needs asked
   * again on the locked connection: the handler refuses a caller without
   * them first, and a grant withdrawn while the request waited for the lock
   * must not still let the write through.
   */
  const write = <A, E, R>(
    tenantId: string,
    as: Principal,
    codes: readonly ProviderPermission[],
    body: () => Effect.Effect<A, E, R>,
  ) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          for (const code of codes) yield* rbac.require(as, code)
          return yield* body()
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))

  /** somebody who may arrange doors, or configure them */
  const requireEither = Effect.fn('Iam.providers.requireEither')(function* (as: Principal) {
    if ((yield* rbac.hasPermission(as, MANAGE)) || (yield* rbac.hasPermission(as, TRUST))) return
    return yield* new AccessDenied({ reason: 'permission not held' })
  })

  /** the door as it stands, at the version the caller read */
  const current = Effect.fn('Iam.providers.current')(function* (
    tenantId: string,
    providerId: string,
    expectedVersion: number,
  ) {
    const provider = yield* oneProvider(tenantId, providerId)
    if (!provider) return yield* new ProviderNotFound()
    if (provider.version !== expectedVersion) {
      return yield* new ProviderVersionConflict({ currentVersion: provider.version })
    }
    return provider
  })

  /**
   * The driver's own say on what an entrance of its kind is made of; only a
   * kind a tenant adds for itself has one. The platform's own door is
   * provisioned, never added and never configured.
   */
  const kindOf = Effect.fn('Iam.providers.kindOf')(function* (type: string) {
    const provisioning = (yield* drivers.forType(type))?.driver.provisioning
    if (provisioning?.mode !== 'tenant-managed') return yield* new ProviderKindUnavailable()
    return provisioning.entrance
  })

  /**
   * A door in service stays able to let people in: asked on the state being
   * committed, after any write that could take something it needs away.
   *
   * What it lacked before the write is not this write's doing. A secret that
   * stopped decrypting leaves a door in service lacking it, and whoever may
   * only arrange doors still has to be able to rename that one; so with the
   * gaps it had before, only a gap the write opens is refused.
   */
  const stillReady = Effect.fn('Iam.providers.stillReady')(function* (
    provider: { tenantId: string; id: string; type: string; enabled: boolean },
    config: unknown,
    before: readonly ReadinessGap[] = [],
  ) {
    if (!provider.enabled) return
    const answer = yield* readiness({ ...provider, config })
    const opened = answer.missing.filter((gap) => !before.some((had) => sameGap(had, gap)))
    if (opened.length > 0) return yield* new ProviderConfigIncomplete({ missing: opened })
  })

  return {
    recoveryRemains,
    write,
    requireEither,
    current,
    kindOf,
    stillReady,
  }
}

export type ProvidersAuthority = ReturnType<typeof makeProvidersAuthority>
