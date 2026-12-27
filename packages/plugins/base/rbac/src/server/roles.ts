import { Effect } from 'effect'
import { makeRoleBasics } from './roles/basics.ts'
import { rolesDeps, type RolesPorts } from './roles/deps.ts'
import { makeRoleEligibility } from './roles/eligibility.ts'
import { makeRoleLifecycle } from './roles/lifecycle.ts'
import { makeRolePermissions } from './roles/permissions.ts'
import { makeRoleRules } from './roles/rules.ts'

// The role lifecycle: draft, active, disabled.
//
// The management api creates drafts only. A role becomes usable through
// activation, and that is where completeness is checked, once, instead of
// being demanded field by field while somebody is still filling it in. The
// point of the gate is that there is never a role which is enabled and can do
// nothing.

export const make = Effect.fn('Rbac.roles.make')(function* (ports: RolesPorts) {
  const deps = yield* rolesDeps(ports)
  const basics = makeRoleBasics(deps)
  const permissions = makeRolePermissions(deps, basics)
  const eligibility = makeRoleEligibility(deps, basics)
  const lifecycle = makeRoleLifecycle(deps, basics)
  return {
    ...lifecycle,
    ...permissions,
    ...eligibility,
    ...makeRoleRules(deps, basics, permissions, eligibility, lifecycle),
  }
})
