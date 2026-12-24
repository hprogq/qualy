import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { LastAdministrator } from '@qualy/rbac-contract/effect'
import { GrantRevoked } from '../../actions.ts'
import { revokeGrant } from '../db.ts'
import { GrantNotFound, GrantResourceBound } from '../errors.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import { grantLabel, oneGrant, unrevokedGrants } from './rows.ts'
import { targetOf } from './writes.ts'

// Taking a role back.

export const makeRevoking = (
  deps: GrantsDeps,
  { write, mayTakeBack, mayTakeBackConfined }: GrantAuthority,
) => {
  const { audit, actorOf } = deps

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
          // withdrawn, not deleted: who held what, where and until when, and
          // who took it back, is history the row keeps
          yield* revokeGrant(tenantId, grantId, actor.userId)
          // checked against the state the removal actually leaves behind
          yield* keepsAdministrator(tenantId)
          yield* audit.record(GrantRevoked, {
            tenantId,
            actor: actorOf(actor),
            target: {
              id: grantId,
              label: yield* grantLabel(tenantId, grant.userId, grant.roleId),
            },
            ...(grant.orgNodeId === null ? {} : { organizationId: grant.orgNodeId }),
            details: { userId: grant.userId, roleId: grant.roleId },
          })
        }),
      )
    }),

    /**
     * Authority confined to one object, taken back through that object's
     * owner: the other door, beside `revoke`, which refuses these.
     *
     * Asks what `mayTakeBackConfined` asks, under the tenant's lock. Answers
     * whether a grant nobody had withdrawn fell.
     */
    revokeConfined: Effect.fn('Rbac.grants.revokeConfined')(function* (input: {
      tenantId: string
      grantId: string
      resource: { namespace: string; type: string; id: string }
      actor: Principal
      authority: 'appointment' | 'record-closing'
    }) {
      return yield* write(input.tenantId, () =>
        Effect.gen(function* () {
          const [grant] = yield* unrevokedGrants(input.tenantId, [input.grantId])
          if (!grant) return false
          yield* mayTakeBackConfined(input, grant)
          yield* revokeGrant(input.tenantId, input.grantId, input.actor.userId)
          yield* audit.record(GrantRevoked, {
            tenantId: input.tenantId,
            actor: actorOf(input.actor),
            target: {
              id: input.grantId,
              label: yield* grantLabel(input.tenantId, grant.userId, grant.roleId),
            },
            ...(grant.orgNodeId === null ? {} : { organizationId: grant.orgNodeId }),
            details: { userId: grant.userId, roleId: grant.roleId },
          })
          return true
        }),
      )
    }),

    /**
     * Which of these confined grants `revokeConfined` would take back from
     * this actor on `appointment` authority, rather than refuse.
     *
     * The same question the revocation asks, grant by grant, so the owner's
     * screen offers the press exactly where the write accepts it. A grant
     * already withdrawn, or not there at all, is in the answer: the
     * revocation has nothing left to refuse. Read without the tenant's
     * lock - the revocation asks again under it.
     */
    revocableConfined: Effect.fn('Rbac.grants.revocableConfined')(function* (input: {
      tenantId: string
      grantIds: readonly string[]
      resource: { namespace: string; type: string; id: string }
      actor: Principal
    }) {
      const [first, ...rest] = [...new Set(input.grantIds)]
      const revocable = new Set<string>()
      if (first === undefined) return revocable
      const found = new Map(
        (yield* unrevokedGrants(input.tenantId, [first, ...rest])).map((grant) => [
          grant.id,
          grant,
        ]),
      )
      // The answer turns on the grant's shape, not on who holds it, beyond
      // whether that is the actor: a round appointing thirty reviewers to one
      // office at one unit is one question, not thirty.
      const asked = new Map<string, boolean>()
      for (const grantId of [first, ...rest]) {
        const grant = found.get(grantId)
        if (grant === undefined) {
          revocable.add(grantId)
          continue
        }
        const shape = JSON.stringify([
          grant.userId === input.actor.userId,
          grant.roleId,
          grant.orgNodeId,
          grant.coverage,
          grant.resourceNamespace,
          grant.resourceType,
          grant.resourceId,
          grant.lapsed,
        ])
        let allowed = asked.get(shape)
        if (allowed === undefined) {
          allowed = yield* mayTakeBackConfined({ ...input, authority: 'appointment' }, grant).pipe(
            Effect.as(true),
            Effect.catchTag(
              ['ACCESS_DENIED', 'TENANT_ADMIN_REQUIRED', 'GRANT_RULE_REFUSED', 'ROLE_NOT_FOUND'],
              () => Effect.succeed(false),
            ),
          )
          asked.set(shape, allowed)
        }
        if (allowed) revocable.add(grantId)
      }
      return revocable
    }),
  }
}
