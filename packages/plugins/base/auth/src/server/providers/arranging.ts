import { Effect } from 'effect'
import { sql } from 'kysely'
import { MAX_PRIMARY_LOGIN_METHODS } from '@qualy/auth-contract/login'
import type { Principal } from '@qualy/rbac-contract'
import {
  ProviderAudienceUpdated,
  ProviderDeleted,
  ProviderRecommended,
  ProvidersReordered,
  ProviderStatusChanged,
} from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { db } from '../db.ts'
import {
  ProviderArrangementInvalid,
  ProviderIsSystem,
  ProviderNotFound,
  UserTypeNotFound,
} from '../errors.ts'
import { endFlowsOfProvider } from '../flows.ts'
import { entranceSecrets } from '../readiness.ts'
import { MANAGE, type ProvidersAuthority } from './authority.ts'
import type { ProvidersDeps } from './deps.ts'
import {
  type AudiencePolicy,
  countUserTypes,
  endSessionsThrough,
  providerRows,
  replaceAudience,
} from './rows.ts'

// Which ways in are in service, for whom, and in which order.

export const makeArranging = (
  deps: ProvidersDeps,
  { recoveryRemains, write, current, stillReady }: ProvidersAuthority,
) => {
  const { audit, secrets } = deps

  return {
    /**
     * In service or out of it. Only a door with everything its kind needs
     * may go in; closing the platform's door can strand the tenant's
     * recovery account exactly as narrowing it can, so that is re-read on
     * the state being committed.
     *
     * Taking a door out of service ends what it opened, in the same
     * transaction: the sessions signed in through it, and the redirects
     * somebody set out on and has not come back from. What it is stays -
     * its settings, its secrets and the accounts bound through it - so
     * putting it back in service is all it takes to use it again.
     */
    setStatus: Effect.fn('Iam.providers.setStatus')(function* (
      tenantId: string,
      providerId: string,
      status: 'active' | 'disabled',
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, [MANAGE], () =>
        Effect.gen(function* () {
          const provider = yield* current(tenantId, providerId, expectedVersion)
          yield* stillReady({ ...provider, enabled: status === 'active' }, provider.config)
          yield* db.query((k) =>
            k
              .updateTable('AuthProvider')
              .set({ enabled: status === 'active', version: provider.version + 1 })
              .where('tenantId', '=', tenantId)
              .where('id', '=', providerId)
              .execute(),
          )
          let endedSessions = 0
          if (status === 'disabled') {
            endedSessions = yield* endSessionsThrough(tenantId, providerId)
            yield* endFlowsOfProvider(tenantId, providerId)
          }
          yield* recoveryRemains(tenantId)
          yield* audit.record(ProviderStatusChanged, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: provider.id, label: provider.name },
            details: { status, endedSessions },
          })
          return provider.version + 1
        }),
      )
    }),

    /**
     * The door, gone for good.
     *
     * The row stays so the history that names it keeps a name to show; what
     * it let people do ends now - the bindings made through it are
     * withdrawn, the sessions it opened end and its secrets are destroyed.
     * The platform's own door is not the tenant's to delete.
     */
    remove: Effect.fn('Iam.providers.remove')(function* (
      tenantId: string,
      providerId: string,
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, [MANAGE], () =>
        Effect.gen(function* () {
          const provider = yield* current(tenantId, providerId, expectedVersion)
          if (provider.isSystem) return yield* new ProviderIsSystem()
          yield* db.query((k) =>
            k
              .updateTable('AuthProvider')
              .set({
                enabled: false,
                deletedAt: sql<Date>`now()`,
                version: provider.version + 1,
                updatedAt: sql<Date>`now()`,
              })
              .where('tenantId', '=', tenantId)
              .where('id', '=', providerId)
              .execute(),
          )
          const revoked = yield* db.query((k) =>
            k
              .updateTable('UserAuthBinding')
              .set({ revokedAt: sql<Date>`now()` })
              .where('tenantId', '=', tenantId)
              .where('authProviderId', '=', providerId)
              .where('revokedAt', 'is', null)
              .returning('id')
              .execute(),
          )
          const ended = yield* db.query((k) =>
            k
              .deleteFrom('Session')
              .where('tenantId', '=', tenantId)
              .where('authProviderId', '=', providerId)
              .returning('id')
              .execute(),
          )
          // a redirect somebody left on has nothing to come back to
          yield* endFlowsOfProvider(tenantId, providerId)
          yield* secrets.deleteOwner(entranceSecrets(tenantId, providerId))
          yield* recoveryRemains(tenantId)
          yield* audit.record(ProviderDeleted, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: provider.id, label: provider.name },
            details: {
              type: provider.type,
              code: provider.code,
              revokedBindings: revoked.length,
              endedSessions: ended.length,
            },
          })
        }),
      )
    }),

    /**
     * How the sign-in page presents its doors, said whole: the ones listed in
     * full in their order, then the rest in theirs. A list that names a
     * stranger or leaves a door out is refused rather than half applied, and
     * so is one that lists more doors in full than the page has room for.
     * A recommended door moved out of the full list stops being recommended:
     * only a door listed in full can be.
     */
    reorder: Effect.fn('Iam.providers.reorder')(function* (
      tenantId: string,
      arrangement: { readonly primary: readonly string[]; readonly secondary: readonly string[] },
      as: Principal,
    ) {
      return yield* write(tenantId, as, [MANAGE], () =>
        Effect.gen(function* () {
          const standing = yield* providerRows(tenantId)
          const known = new Set(standing.map((row) => row.id))
          const primary = [...new Set(arrangement.primary)]
          const secondary = [...new Set(arrangement.secondary)].filter(
            (id) => !primary.includes(id),
          )
          const asked = [...primary, ...secondary]
          if (asked.length !== standing.length || asked.some((id) => !known.has(id))) {
            return yield* new ProviderNotFound()
          }
          if (primary.length > MAX_PRIMARY_LOGIN_METHODS) {
            return yield* new ProviderArrangementInvalid({ reason: 'primary-full' })
          }
          for (const [index, id] of asked.entries()) {
            const listed = index < primary.length
            yield* db.query((k) =>
              k
                .updateTable('AuthProvider')
                .set({
                  sortOrder: index,
                  prominence: listed ? 'primary' : 'secondary',
                  // in one statement with the prominence, or the check that
                  // a recommended door is a primary one refuses the move
                  ...(listed ? {} : { recommended: false }),
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', id)
                .execute(),
            )
          }
          yield* audit.record(ProvidersReordered, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: tenantId },
            details: { order: asked, primary },
          })
        }),
      )
    }),

    /**
     * The one door the tenant recommends, or none. Only a door listed in full
     * can be it; choosing another takes the recommendation from the last.
     */
    recommend: Effect.fn('Iam.providers.recommend')(function* (
      tenantId: string,
      providerId: string | null,
      as: Principal,
    ) {
      return yield* write(tenantId, as, [MANAGE], () =>
        Effect.gen(function* () {
          const standing = yield* providerRows(tenantId)
          const chosen =
            providerId === null ? undefined : standing.find((row) => row.id === providerId)
          if (providerId !== null && chosen === undefined) return yield* new ProviderNotFound()
          if (chosen !== undefined && chosen.prominence !== 'primary') {
            return yield* new ProviderArrangementInvalid({ reason: 'not-primary' })
          }
          const previous = standing.find((row) => row.recommended)
          if (previous?.id === providerId) return
          // cleared first: one recommended door per tenant is an index, and
          // for a moment there would otherwise be two
          yield* db.query((k) =>
            k
              .updateTable('AuthProvider')
              .set({ recommended: false })
              .where('tenantId', '=', tenantId)
              .where('recommended', '=', true)
              .execute(),
          )
          if (chosen !== undefined) {
            yield* db.query((k) =>
              k
                .updateTable('AuthProvider')
                .set({ recommended: true })
                .where('tenantId', '=', tenantId)
                .where('id', '=', chosen.id)
                .execute(),
            )
          }
          yield* audit.record(ProviderRecommended, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: chosen === undefined ? { id: tenantId } : { id: chosen.id, label: chosen.name },
            details: { providerId: chosen?.id ?? null },
          })
        }),
      )
    }),

    /**
     * The audience, replaced whole.
     *
     * Checked after the write, on the state being committed: narrowing the
     * platform's door can shut out the recovery account, so its own way in
     * is re-read inside the transaction. Whoever it no longer admits is
     * signed out of the sessions it opened for them, in the same
     * transaction; their accounts bound through it stay.
     */
    setAudience: Effect.fn('Iam.providers.setAudience')(function* (
      tenantId: string,
      providerId: string,
      policy: AudiencePolicy,
      expectedVersion: number,
      as: Principal,
    ) {
      return yield* write(tenantId, as, [MANAGE], () =>
        Effect.gen(function* () {
          const provider = yield* current(tenantId, providerId, expectedVersion)
          const userTypeIds = policy.mode === 'allow-list' ? [...new Set(policy.userTypeIds)] : []
          if (userTypeIds.length > 0) {
            const found = yield* countUserTypes(tenantId, userTypeIds)
            if (found !== userTypeIds.length) return yield* new UserTypeNotFound()
          }
          yield* replaceAudience(tenantId, providerId, policy.mode, userTypeIds)
          const endedSessions =
            policy.mode === 'allow-list'
              ? yield* endSessionsThrough(tenantId, providerId, userTypeIds)
              : 0
          yield* recoveryRemains(tenantId)
          yield* audit.record(ProviderAudienceUpdated, {
            tenantId,
            actor: yield* actorOf(tenantId, as),
            target: { id: provider.id, label: provider.name },
            details: { mode: policy.mode, userTypeCount: userTypeIds.length, endedSessions },
          })
          return provider.version + 1
        }),
      )
    }),
  }
}
