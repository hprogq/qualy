import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import {
  lockTenant,
  oneRoleProjected,
  rolePermissionCodes,
  type RoleRow as RoleProjection,
  rolesOfTenant,
} from '../db.ts'
import { RoleConflict, RoleIncomplete, RoleNotFound, RoleVersionConflict } from '../errors.ts'
import type { RolesDeps } from './deps.ts'
import { lockRoleRow, roleModes, roleSetSizes } from './rows.ts'

// What every change of a role does alike.

const roleConstraints: Record<string, () => RoleConflict> = {
  uq_roles_tenant_code: () => new RoleConflict(),
  uq_roles_tenant_name: () => new RoleConflict(),
}

export const makeRoleBasics = (deps: RolesDeps) => {
  const { withDb, requireHeld } = deps

  // The handler refuses a caller without the permission before any of this;
  // it is asked again under the lock because a grant withdrawn while the
  // request waited for it must not still let one last edit through.
  const write = <A, E, R>(
    tenantId: string,
    actor: Principal,
    code: 'iam.role.manage' | 'iam.role.appointment.manage',
    body: () => Effect.Effect<A, E, R>,
  ) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          yield* requireHeld(actor, code)
          return yield* body()
        }),
      ),
    ).pipe(
      translateConstraints(roleConstraints),
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
    )

  const lockRole = Effect.fn('Rbac.roles.lock')(function* (
    tenantId: string,
    roleId: string,
    expectedVersion?: number,
  ) {
    const row = yield* lockRoleRow(tenantId, roleId)
    if (!row) return yield* new RoleNotFound()
    if (expectedVersion !== undefined && row.version !== expectedVersion) {
      return yield* new RoleVersionConflict({ currentVersion: row.version })
    }
    return row
  })

  const codesOf = (tenantId: string, roleId: string) => rolePermissionCodes(tenantId, roleId)

  /**
   * Everything a usable role needs, checked at the moment it becomes usable.
   *
   * A role whose only capabilities come from a plugin nobody loaded grants
   * nothing, so it counts as having none. Every role says who may hold it,
   * whatever its kind: one nobody is eligible for is as inert as one with no
   * permissions, and leaving that set empty for tenant roles is what let the
   * grant check skip it. Only an anchored role must say what it may anchor to.
   */
  const assertComplete = Effect.fn('Rbac.roles.assertComplete')(function* (
    tenantId: string,
    role: { id: string; kind: 'tenant' | 'org' },
    active: ReadonlySet<string>,
  ) {
    const missing: ('permissions' | 'user-types' | 'org-types')[] = []
    const codes = yield* codesOf(tenantId, role.id)
    if (codes.filter((code) => active.has(code)).length === 0) missing.push('permissions')
    const counts = yield* roleSetSizes(tenantId, role.id)
    const modes = yield* roleModes(tenantId, role.id)
    if (modes.eligibilityMode === 'allow-list' && counts.userTypes === 0) missing.push('user-types')
    if (role.kind === 'org' && modes.anchorMode === 'allow-list' && counts.orgTypes === 0) {
      missing.push('org-types')
    }
    if (missing.length > 0) return yield* new RoleIncomplete({ missing })
  })

  /**
   * What a role actually grants, and what it merely names.
   *
   * A configured code whose plugin is no longer loaded authorizes nothing, so
   * presenting it as effective would tell an administrator the role does
   * something it does not; dropping it would tell them it was taken away.
   */
  const permissionsOf = (role: RoleProjection, active: ReadonlySet<string>) =>
    role.permissionMode === 'all-active'
      ? { active: [...active].sort(), unavailable: [] }
      : {
          active: role.permissions.filter((code) => active.has(code)),
          unavailable: role.permissions.filter((code) => !active.has(code)),
        }

  const project = (tenantId: string, roleId?: string) =>
    Effect.gen(function* () {
      if (roleId === undefined) return yield* rolesOfTenant(tenantId)
      const one = yield* oneRoleProjected(tenantId, roleId)
      return one ? [one] : []
    }).pipe(Effect.orDie)

  return {
    write,
    lockRole,
    codesOf,
    assertComplete,
    permissionsOf,
    project,
  }
}

export type RoleBasics = ReturnType<typeof makeRoleBasics>
