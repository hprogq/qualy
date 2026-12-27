import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { RolePermissionsUpdated } from '../../actions.ts'
import { grantRuleTargets, rolePermissionCodes } from '../db.ts'
import { PermissionNotFound, RoleIsSystem, RoleNotFound, RoleTargetMismatch } from '../errors.ts'
import { assertMayDefineRole } from '../escalation.ts'
import type { RoleBasics } from './basics.ts'
import type { RolesDeps } from './deps.ts'
import { assertGranterCapability } from './eligibility.ts'
import { addPermissions, bumpRole, noteWithdrawals, oneRole, prunePermissions } from './rows.ts'

// What a role carries.

export const makeRolePermissions = (
  deps: RolesDeps,
  { write, lockRole, assertComplete }: RoleBasics,
) => {
  const { audit, actorOf, authorityFor, keepsAdministrator } = deps

  return {
    /**
     * What the role carries, split by whether it can still be used.
     *
     * A code whose plugin is unloaded grants nothing, but it has not been
     * taken away either, so it is reported rather than hidden.
     */
    getPermissions: Effect.fn('Rbac.roles.getPermissions')(function* (
      tenantId: string,
      roleId: string,
      actor: Principal,
    ) {
      const active = authorityFor(actor).catalog()
      const role = yield* oneRole(tenantId, roleId).pipe(Effect.orDie)
      if (!role) return yield* new RoleNotFound()
      // an all-active role carries whatever the assembly serves, and stores no
      // rows at all: reading the join alone reported the administrator role as
      // carrying nothing
      if (role.permissionMode === 'all-active') {
        return { active: [...active.keys()].sort(), unavailable: [], version: role.version }
      }
      const codes = yield* rolePermissionCodes(tenantId, roleId).pipe(Effect.orDie)
      return {
        active: codes.filter((code) => active.has(code)).sort(),
        unavailable: codes.filter((code) => !active.has(code)).sort(),
        version: role.version,
      }
    }),

    /** which capabilities the role carries, replaced whole */
    setPermissions: Effect.fn('Rbac.roles.setPermissions')(function* (
      tenantId: string,
      roleId: string,
      codes: readonly string[],
      expectedVersion: number,
      actor: Principal,
    ) {
      const authority = authorityFor(actor)
      return yield* write(tenantId, actor, 'iam.role.manage', () =>
        Effect.gen(function* () {
          const role = yield* lockRole(tenantId, roleId, expectedVersion)
          if (role.permissionMode === 'all-active') return yield* new RoleIsSystem()
          const wanted = [...new Set(codes)]

          // only codes the catalog currently serves: a row left behind by an
          // unloaded plugin is not something anyone may grant
          const active = authority.catalog()
          const called = (code: string) => active.get(code)?.name ?? code
          const unknown = wanted.filter((code) => !active.has(code))
          if (unknown.length > 0) {
            return yield* new PermissionNotFound({ permissions: unknown.sort() })
          }
          const wantedTarget = role.kind === 'org' ? 'org-node' : 'tenant'
          const mismatched = wanted.filter((code) => active.get(code)!.target !== wantedTarget)
          if (mismatched.length > 0) {
            return yield* new RoleTargetMismatch({ permissions: mismatched.sort() })
          }
          yield* assertMayDefineRole(authority, wanted)
          // the edges this office already owns are part of what it is: taking
          // away the capability that makes them sound is a decision about the
          // appointment graph, and it has to be made there first
          yield* assertGranterCapability(
            role,
            (yield* grantRuleTargets(tenantId, role.id)).length,
            new Set(wanted),
          )

          const before = yield* rolePermissionCodes(tenantId, role.id)
          const added = wanted.filter((code) => !before.includes(code)).sort()
          const removed = before.filter((code) => active.has(code) && !wanted.includes(code)).sort()
          // asking for what it carries already is no edit: it spends no version
          if (added.length === 0 && removed.length === 0) return role.version
          yield* prunePermissions(tenantId, role.id, [...active.keys()], wanted)
          // one that is not in force carries nothing to be taken back from anybody
          if (role.status === 'active') {
            yield* noteWithdrawals(tenantId, role.id, removed, actor.userId)
          }
          yield* addPermissions(tenantId, role.id, wanted, actor.userId)
          yield* bumpRole(tenantId, role.id)
          yield* audit.record(RolePermissionsUpdated, {
            tenantId,
            actor: actorOf(actor),
            target: { id: role.id, label: role.name },
            details: {
              added,
              removed,
              changes: [
                ...added.map((code) => ({ field: 'added', from: null, to: called(code) })),
                ...removed.map((code) => ({ field: 'removed', from: null, to: called(code) })),
              ],
            },
          })
          // an active role that just lost everything would be live and grant
          // nothing, so activation's completeness rule applies here too
          if (role.status === 'active') {
            yield* assertComplete(tenantId, role, new Set(active.keys()))
          }
          yield* keepsAdministrator(tenantId)
          return role.version + 1
        }),
      )
    }),
  }
}
