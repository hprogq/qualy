import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { LastAdministrator } from '@qualy/rbac-contract/effect'
import { GrantRevoked } from '../../actions.ts'
import { revokeGrants } from '../db.ts'
import { GrantNotFound, GrantResourceBound } from '../errors.ts'
import type { GrantQuestions } from './asking.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import { grantLabels, oneGrant, unrevokedGrants } from './rows.ts'
import { targetOf } from './writes.ts'

// Taking a role back.

export const makeRevoking = (
  { audit, actorOf }: GrantsDeps,
  { write, mayTakeBack }: GrantAuthority,
  { againstTakingBack }: GrantQuestions,
) => {
  /**
   * Withdrawn, not deleted: who held what, where and until when, and who took
   * it back, is history the row keeps.
   */
  const withdraw = Effect.fn('Rbac.grants.withdraw')(function* (
    tenantId: string,
    grants: readonly {
      readonly id: string
      readonly userId: string
      readonly roleId: string
      readonly orgNodeId: string | null
    }[],
    actor: Principal,
  ) {
    yield* revokeGrants(
      tenantId,
      grants.map(({ id }) => id),
      actor.userId,
    )
    const labelOf = yield* grantLabels(tenantId, grants)
    yield* audit.recordAll(
      GrantRevoked,
      grants.map((grant) => ({
        tenantId,
        actor: actorOf(actor),
        target: { id: grant.id, label: labelOf(grant) },
        ...(grant.orgNodeId === null ? {} : { organizationId: grant.orgNodeId }),
        details: { userId: grant.userId, roleId: grant.roleId },
      })),
    )
  })

  return {
    revoke: Effect.fn('Rbac.grants.revoke')(function* (
      tenantId: string,
      grantId: string,
      actor: Principal,
      keepsAdministrator: (tenantId: string) => Effect.Effect<void, LastAdministrator>,
    ) {
      yield* write(tenantId, () =>
        Effect.gen(function* () {
          const grant = yield* oneGrant(tenantId, grantId)
          if (!grant) return yield* new GrantNotFound()
          // authority confined to one object goes back through the owner of
          // that object, which keeps its own record of having accepted it
          if (grant.resourceId !== null) {
            return yield* new GrantResourceBound({
              namespace: grant.resourceNamespace ?? '',
              type: grant.resourceType ?? '',
            })
          }
          yield* mayTakeBack(actor, tenantId, grant, targetOf(grant))
          yield* withdraw(tenantId, [{ id: grantId, ...grant }], actor)
          // checked against the state the removal actually leaves behind
          yield* keepsAdministrator(tenantId)
        }),
      )
    }),

    /**
     * Several taken back at once, by the questions one is asked; all of them,
     * or none. One somebody had withdrawn already is left as it is.
     */
    revokeMany: Effect.fn('Rbac.grants.revokeMany')(function* (
      tenantId: string,
      grantIds: readonly string[],
      actor: Principal,
      keepsAdministrator: (tenantId: string) => Effect.Effect<void, LastAdministrator>,
    ) {
      yield* write(tenantId, () =>
        Effect.gen(function* () {
          const grants = (yield* unrevokedGrants(tenantId, [...new Set(grantIds)])).filter(
            ({ lapsed }) => !lapsed,
          )
          for (const grant of grants) {
            if (grant.resourceId !== null) {
              return yield* new GrantResourceBound({
                namespace: grant.resourceNamespace ?? '',
                type: grant.resourceType ?? '',
              })
            }
            yield* mayTakeBack(actor, tenantId, grant, targetOf(grant))
          }
          if (grants.length === 0) return
          yield* withdraw(tenantId, grants, actor)
          yield* keepsAdministrator(tenantId)
        }),
      )
    }),

    /**
     * Authority confined to one object, taken back through that object's
     * owner: the other door, beside `revoke`, which refuses these.
     *
     * Asks what `mayTakeBackConfined` asks, under the tenant's lock, and
     * refuses all of them for what speaks against one. Answers which of them
     * fell: one somebody had withdrawn already is left as it is.
     */
    revokeConfined: Effect.fn('Rbac.grants.revokeConfined')(function* (input: {
      tenantId: string
      grantIds: readonly string[]
      resource: { namespace: string; type: string; id: string }
      actor: Principal
      authority: 'appointment' | 'record-closing'
    }) {
      return yield* write(input.tenantId, () =>
        Effect.gen(function* () {
          const grants = yield* unrevokedGrants(input.tenantId, input.grantIds)
          if (grants.length === 0) return []
          const failure = (yield* againstTakingBack(input, grants)).find((one) => one !== null)
          if (failure) return yield* Effect.fail(failure)
          yield* withdraw(input.tenantId, grants, input.actor)
          return grants.map(({ id }) => id)
        }),
      )
    }),

    /**
     * Which of these confined grants `revokeConfined` would take back from
     * this actor on `appointment` authority, rather than refuse.
     *
     * The same question the revocation asks, so the owner's screen offers the
     * press exactly where the write accepts it. A grant already withdrawn, or
     * not there at all, is in the answer: the revocation has nothing left to
     * refuse. Read without the tenant's lock - the revocation asks again
     * under it.
     */
    revocableConfined: Effect.fn('Rbac.grants.revocableConfined')(function* (input: {
      tenantId: string
      grantIds: readonly string[]
      resource: { namespace: string; type: string; id: string }
      actor: Principal
    }) {
      const grants = yield* unrevokedGrants(input.tenantId, input.grantIds)
      const failures = yield* againstTakingBack({ ...input, authority: 'appointment' }, grants)
      const refused = new Set(grants.filter((_, n) => failures[n] !== null).map(({ id }) => id))
      return new Set(input.grantIds.filter((id) => !refused.has(id)))
    }),
  }
}
