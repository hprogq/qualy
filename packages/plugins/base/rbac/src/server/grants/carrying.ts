import { Effect } from 'effect'
import type { GrantTarget, Principal } from '@qualy/rbac-contract'
import { grantRuleTargets, rolePermissionCodes, rolePermissionMode } from '../db.ts'
import { RoleNotFound } from '../errors.ts'
import type { GrantAuthority } from './authority.ts'

// What a role would bring whoever takes it, which is what a grant to oneself
// is measured by.

export const makeCarrying = ({ mayAppointRole }: GrantAuthority) => {
  /** the authority a role carries, as the self-grant guard measures it */
  const carriedBy = Effect.fn('Rbac.grants.carriedBy')(function* (
    actor: Principal,
    tenantId: string,
    roleId: string,
    target: GrantTarget,
  ) {
    const role = yield* rolePermissionMode(tenantId, roleId)
    if (!role) return yield* new RoleNotFound()
    // The offices this one appoints travel with it. Whether each is already
    // the actor's to appoint is asked through the same function the write
    // asks it with, so "already mine" cannot mean one thing while the guard
    // runs and another the moment the new role is used. It is asked across
    // the new grant's coverage, not at its anchor alone: a subtree grant
    // appoints at every node below, and a self holding at the anchor does
    // not already. Only the answer leaves here: which offices exist is not
    // this decision's to hand out.
    let gainsAppointments = false
    for (const office of yield* grantRuleTargets(tenantId, roleId)) {
      const mine = yield* mayAppointRole(actor, tenantId, office.id, target, 'coverage').pipe(
        Effect.as(true),
        Effect.catchTag('GRANT_RULE_REFUSED', () => Effect.succeed(false)),
      )
      if (!mine) {
        gainsAppointments = true
        break
      }
    }
    if (role.mode === 'all-active') return { codes: [], allActive: true, gainsAppointments }
    const codes = yield* rolePermissionCodes(tenantId, roleId)
    return { codes, allActive: false, gainsAppointments }
  })

  return { carriedBy }
}

export type Carrying = ReturnType<typeof makeCarrying>
