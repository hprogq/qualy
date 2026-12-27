import { Effect } from 'effect'
import { requestLocale } from '@qualy/api-kit/locale'
import { codeFrom } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { render } from '@qualy/text'
import type { RoleRow as RoleProjection } from '../db.ts'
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

/** which roles a caller may give to somebody somewhere, among all there are */
const rolesOf = Effect.fnUntraced(function* (principal: Principal) {
  const access = yield* Access
  const read = yield* access.roles.rules(principal.tenantId, principal)
  const scope = yield* access.grantScopeFor(principal)
  const held = yield* access.grants.heldBy(principal.tenantId, principal.userId)
  return {
    ...read,
    /** the same three questions a grant is asked, as far as they go without a place */
    grantable: ({ id, kind, systemKey }: RoleProjection) =>
      (kind === 'tenant'
        ? scope.tenantGrants.manage
        : scope.manage.tenantWide || scope.manage.anchors.length > 0) &&
      (scope.administrator ||
        (systemKey === null &&
          read.roles.some((one) => held.has(one.role.id) && one.appoints.includes(id)))),
    /** held by the caller themselves, whatever they may give */
    holds: ({ id }: RoleProjection) => held.has(id),
    /** whether they may give anything to anybody at all */
    gives: scope.tenantGrants.manage || scope.manage.tenantWide || scope.manage.anchors.length > 0,
  }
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

  getRoleRules: Effect.fn('access.getRoleRules.handler')(function* () {
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.read')
    const { roles, userTypes, orgTypes, grantable } = yield* rolesOf(principal)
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

  offerRoles: Effect.fn('access.offerRoles.handler')(function* ({ payload }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    const { roles, orgTypes, grantable, holds, gives } = yield* rolesOf(principal)
    if (!gives) return yield* new AccessDenied({ reason: 'cannot give roles' })
    const people = yield* access.grants.kindsOf(principal.tenantId, payload.userIds)
    const placeName = new Map(orgTypes.map(({ id, name }) => [id, name]))
    // one they hold themselves, or could give were it open, is one they will
    // look for: it is there, and says why it is not theirs to give
    const refusalOf = (role: RoleProjection) =>
      role.assignable ? (grantable(role) ? null : ('authority' as const)) : ('closed' as const)
    return {
      roles: roles
        .map(({ role }) => role)
        .filter((role) => role.status === 'active' && (grantable(role) || holds(role)))
        .map((role) => {
          const administrator = role.systemKey !== null
          const anybody = administrator || role.eligibilityMode === 'unrestricted'
          return {
            id: role.id,
            name: role.name,
            kind: role.kind,
            administrator,
            places:
              role.anchorMode === 'allow-list'
                ? role.allowedOrgTypes.flatMap((id) => placeName.get(id) ?? [])
                : null,
            unfit: people.filter(
              ({ userTypeId, enabled }) =>
                !enabled || !(anybody || role.allowedUserTypes.includes(userTypeId ?? '')),
            ).length,
            refusal: refusalOf(role),
          }
        }),
    }
  }),

  changeRoleRules: Effect.fn('access.changeRoleRules.handler')(function* ({ payload }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    yield* access.roles.changeRules(principal.tenantId, payload, principal)
    return { ok: true as const }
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

  deleteRole: Effect.fn('access.deleteRole.handler')(function* ({ params, query }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.role.manage')
    yield* access.roles.remove(principal.tenantId, params.roleId, Number(query.version), principal)
    return { ok: true as const }
  }),
})
