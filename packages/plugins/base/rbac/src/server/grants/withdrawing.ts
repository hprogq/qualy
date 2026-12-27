import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { GrantRevoked } from '../../actions.ts'
import { revokeGrants } from '../db.ts'
import type { GrantsDeps } from './deps.ts'
import { grantLabels } from './rows.ts'

export const makeWithdrawing = ({ audit, actorOf }: GrantsDeps) => ({
  /**
   * Withdrawn, not deleted: who held what, where and until when, and who took
   * it back, is history the row keeps.
   */
  withdraw: Effect.fn('Rbac.grants.withdraw')(function* (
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
  }),
})

export type Withdrawing = ReturnType<typeof makeWithdrawing>
