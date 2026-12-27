import { Effect } from 'effect'
import { requestLocale } from '@qualy/api-kit/locale'
import { codeFrom } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Rbac } from '@qualy/rbac-contract/effect'
import { render } from '@qualy/text'
import type { RoleRow as RoleProjection } from '../db.ts'
import { ESCALATE } from '../escalation.ts'
import { Access } from '../index.ts'
import { handlersOf } from './handler.ts'

// Roles: what each carries, and whom it may be given to.

/** the projection a role screen reads, assembled from the row and the catalog */
const toRoleShape = (
  role: RoleProjection,
  permissions: { active: readonly string[]; unavailable: readonly string[] },
) => ({
  id: role.id,
  code: role.code,
  name: role.name,
  description: role.description,
  kind: role.kind,
  status: role.status,
  holdsEveryPermission: role.permissionMode === 'all-active',
  systemKey: role.systemKey,
  assignable: role.assignable,
  version: role.version,
  grantCount: role.grantCount,
  everGranted: role.everGranted,
  permissions: permissions.active,
  unavailablePermissions: permissions.unavailable,
  holderPolicy:
    role.eligibilityMode === 'unrestricted'
      ? { mode: 'unrestricted' as const }
      : { mode: 'allow-list' as const, userTypeIds: role.allowedUserTypes },
  // null, not an empty list: a tenant role has no anchor policy at all
  anchorPolicy:
    role.anchorMode === null
      ? null
      : role.anchorMode === 'unrestricted'
        ? { mode: 'unrestricted' as const }
        : { mode: 'allow-list' as const, orgTypeIds: role.allowedOrgTypes },
})

export const roleHandlers = handlersOf({
  listPermissions: Effect.fn('access.listPermissions.handler')(function* ({ query }) {
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    const locale = yield* requestLocale
    const search = query.search?.trim().toLowerCase()
    const permissions = (yield* rbac.listPermissions({
      target: query.target,
      plugin: query.plugin,
    })).filter(
      (definition) =>
        !search ||
        definition.code.toLowerCase().includes(search) ||
        // the label the reader sees, in the language they read it in
        render(definition.name, { locale }).toLowerCase().includes(search),
    )
    return {
      // sorted by code, as the registry's own reads are: the checkbox list
      // a client renders is in whatever order it receives
      permissions: [...permissions]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((definition) => ({
          code: definition.code,
          plugin: definition.plugin,
          name: render(definition.name, { locale }),
          description:
            definition.description === undefined
              ? null
              : render(definition.description, { locale }),
          groupKey: definition.groupKey ?? null,
          group: definition.group === undefined ? null : render(definition.group, { locale }),
          target: definition.target,
        })),
    }
  }),

  getRoleOptions: Effect.fn('access.getRoleOptions.handler')(function* () {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    return yield* access.roles.options(principal.tenantId)
  }),

  listRoles: Effect.fn('access.listRoles.handler')(function* ({ query }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    const found = yield* access.roles.list(principal.tenantId, query, principal)
    return {
      roles: found.map(({ role, permissions }) => toRoleShape(role, permissions)),
      capabilities: {
        canManage: yield* rbac.hasPermission(principal, 'iam.role.manage'),
        canEscalate: yield* rbac.hasPermission(principal, ESCALATE),
      },
    }
  }),

  getRoleRules: Effect.fn('access.getRoleRules.handler')(function* () {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    const { roles, userTypes, orgTypes } = yield* access.roles.rules(principal.tenantId, principal)
    const scope = yield* access.grantScopeFor(principal)
    const held = yield* access.grants.heldBy(principal.tenantId, principal.userId)
    /** the same three questions a grant is asked, as far as they go without a place */
    const grantable = ({ id, kind, systemKey }: RoleProjection) =>
      (kind === 'tenant'
        ? scope.tenantGrants.manage
        : scope.manage.tenantWide || scope.manage.anchors.length > 0) &&
      (scope.administrator ||
        (systemKey === null &&
          roles.some((one) => held.has(one.role.id) && one.appoints.includes(id))))
    return {
      userTypes,
      orgTypes,
      roles: roles.map(({ role, permissions, ...facts }) => ({
        ...toRoleShape(role, permissions),
        ...facts,
        grantable: grantable(role),
      })),
      capabilities: {
        canManage: yield* rbac.hasPermission(principal, 'iam.role.manage'),
        canAppoint: yield* rbac.hasPermission(principal, 'iam.role.appointment.manage'),
      },
    }
  }),

  changeRoleRules: Effect.fn('access.changeRoleRules.handler')(function* ({ payload }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    yield* access.roles.changeRules(principal.tenantId, payload, principal)
    return { ok: true as const }
  }),

  getRole: Effect.fn('access.getRole.handler')(function* ({ params }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    const { role, permissions } = yield* access.roles.get(
      principal.tenantId,
      params.roleId,
      principal,
    )
    return { role: toRoleShape(role, permissions) }
  }),

  createRole: Effect.fn('access.createRole.handler')(function* ({ payload }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    // the created row's status and version travel back, so a client can
    // continue without a read: the management api creates drafts only
    const { like, kind, ...named } = payload
    const input = { ...named, code: payload.code ?? codeFrom(payload.name, 'role') }
    return {
      id:
        like === undefined
          ? yield* access.roles.create(principal.tenantId, { ...input, kind }, principal)
          : yield* access.roles.createLike(principal.tenantId, { ...input, like }, principal),
      status: 'draft' as const,
      version: 1,
    }
  }),

  updateRole: Effect.fn('access.updateRole.handler')(function* ({ params, payload }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    const { version, ...fields } = payload
    return {
      version: yield* access.roles.update(
        principal.tenantId,
        params.roleId,
        fields,
        version,
        principal,
      ),
    }
  }),

  setRoleStatus: Effect.fn('access.setRoleStatus.handler')(function* ({ params, payload }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    return {
      version: yield* access.roles.setStatus(
        principal.tenantId,
        params.roleId,
        payload.status,
        payload.version,
        principal,
      ),
    }
  }),

  getRolePermissions: Effect.fn('access.getRolePermissions.handler')(function* ({ params }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    const carried = yield* access.roles.getPermissions(principal.tenantId, params.roleId, principal)
    return { codes: carried.active, version: carried.version }
  }),

  setRolePermissions: Effect.fn('access.setRolePermissions.handler')(function* ({
    params,
    payload,
  }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    return {
      version: yield* access.roles.setPermissions(
        principal.tenantId,
        params.roleId,
        payload.codes,
        payload.version,
        principal,
      ),
    }
  }),

  getRoleEligibility: Effect.fn('access.getRoleEligibility.handler')(function* ({ params }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    return yield* access.roles.getEligibility(principal.tenantId, params.roleId)
  }),

  getRoleGrantableRoles: Effect.fn('access.getRoleGrantableRoles.handler')(function* ({ params }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    return yield* access.roles.getGrantableRoles(principal.tenantId, params.roleId)
  }),

  setRoleGrantableRoles: Effect.fn('access.setRoleGrantableRoles.handler')(function* ({
    params,
    payload,
  }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    // the appointment graph is security policy of its own: who appoints
    // whom routes authority, so redrawing it is not ordinary role editing
    yield* rbac.require(principal, 'iam.role.appointment.manage')
    return {
      version: yield* access.roles.setGrantableRoles(
        principal.tenantId,
        params.roleId,
        payload.roleIds,
        payload.version,
        principal,
      ),
    }
  }),

  setRoleEligibility: Effect.fn('access.setRoleEligibility.handler')(function* ({
    params,
    payload,
  }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    return {
      version: yield* access.roles.setEligibility(
        principal.tenantId,
        params.roleId,
        payload,
        payload.version,
        principal,
      ),
    }
  }),

  deleteRole: Effect.fn('access.deleteRole.handler')(function* ({ params, query }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    yield* access.roles.remove(principal.tenantId, params.roleId, Number(query.version), principal)
    return { ok: true as const }
  }),
})
