import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { requestLocale } from '@qualy/api-kit/locale'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { render } from '@qualy/text'
import type { GrantRow } from '../grants/rows.ts'
import { Access } from '../index.ts'
import { handlersOf } from './handler.ts'

// Who holds which role, and what that lets them do.

const toGrantShape = (row: GrantRow) => ({
  id: row.id,
  userId: row.userId,
  userDisplayName: row.userDisplayName,
  userBusinessNo: row.userBusinessNo,
  grantedAt: new Date(row.createdAt).toISOString(),
  roleId: row.roleId,
  roleCode: row.roleCode,
  roleName: row.roleName,
  roleKind: row.roleKind,
  roleStatus: row.roleStatus,
  target:
    row.orgNodeId === null
      ? ({ kind: 'tenant' } as const)
      : ({
          kind: 'org-node',
          orgNodeId: row.orgNodeId,
          orgNodeName: row.orgNodeName ?? '',
          coverage: row.coverage ?? 'self',
        } as const),
  manageable: row.manageable,
  scoped: row.scoped,
  resource:
    row.resourceId === null
      ? null
      : {
          namespace: row.resourceNamespace ?? '',
          type: row.resourceType ?? '',
          id: row.resourceId,
        },
  validFrom: row.validFrom == null ? null : new Date(row.validFrom).toISOString(),
  validUntil: row.validUntil == null ? null : new Date(row.validUntil).toISOString(),
})

/** a stated end as the services count time; none stated is no end */
const instantOf = (until: string | null | undefined) => (until == null ? null : Date.parse(until))

export const grantHandlers = handlersOf({
  listRoleGrants: Effect.fn('access.listRoleGrants.handler')(function* ({ query }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const filter = { orgNodeId: query.orgNodeId, roleId: query.roleId }
    if (query.page !== undefined) {
      const found = yield* access.grants.page(
        principal.tenantId,
        { ...filter, ...(query.search === undefined ? {} : { search: query.search.trim() }) },
        yield* access.grantScopeFor(principal),
        { page: pageNumber(query.page), limit },
      )
      return {
        items: found.rows.map(toGrantShape),
        nextCursor: null,
        total: found.total,
        page: found.page,
        pageSize: limit,
      }
    }
    // the cursor belongs to this filter and no other
    const fingerprint = `grants:${query.orgNodeId ?? ''}:${query.roleId ?? ''}`
    const key = readQueryCursor(query.cursor, fingerprint, ['uuid'])
    if (key === null) return yield* cursorUnusable()
    const found = yield* access.grants.list(
      principal.tenantId,
      filter,
      yield* access.grantScopeFor(principal),
      { after: key?.[0], limit: limit + 1 },
    )
    const items = found.slice(0, limit)
    const last = items.at(-1)
    return {
      items: items.map(toGrantShape),
      nextCursor: found.length > limit && last ? encodeQueryCursor(fingerprint, [last.id]) : null,
      total: null,
      page: null,
      pageSize: null,
    }
  }),

  getUnitDuties: Effect.fn('access.getUnitDuties.handler')(function* ({ params }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    const scope = yield* access.grantScopeFor(principal)
    // held somewhere, or there is nothing here for the reader at all
    if (!scope.read.tenantWide && scope.read.anchors.length === 0) {
      return yield* new AccessDenied({ reason: 'cannot read role grants' })
    }
    return { duties: yield* access.grants.over(principal.tenantId, params.orgNodeId, scope) }
  }),

  getUserRoleGrants: Effect.fn('access.getUserRoleGrants.handler')(function* ({ params }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    const scope = yield* access.grantScopeFor(principal)
    const found = yield* access.grants.list(principal.tenantId, { userId: params.userId }, scope)
    return {
      grants: found.map(toGrantShape),
      // where the reader may give anything at all: the form offers only
      // those scopes, and nothing to press where there are none
      grantable: {
        tenant: scope.tenantGrants.manage,
        organization: scope.manage.tenantWide || scope.manage.anchors.length > 0,
      },
    }
  }),

  listSelfRoles: Effect.fn('access.listSelfRoles.handler')(function* () {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    const found = yield* access.grants.held(principal.tenantId, principal.userId)
    const catalog = yield* rbac.listPermissions()
    const locale = yield* requestLocale
    const said = new Map(
      catalog.map(({ code, name, group }) => [
        code,
        {
          code,
          name: render(name, { locale }),
          group: group === undefined ? null : render(group, { locale }),
        },
      ]),
    )
    const now = Date.now()
    // a grant that has run out holds nothing; one not begun yet is shown
    // with the day it begins
    const standing = found.filter(
      (row) => row.validUntil == null || new Date(row.validUntil).getTime() > now,
    )
    const carried = new Map<string, readonly string[]>()
    for (const roleId of new Set(standing.map((row) => row.roleId))) {
      const role = yield* access.roles
        .getPermissions(principal.tenantId, roleId, principal)
        .pipe(Effect.orElseSucceed(() => ({ active: [] as readonly string[] })))
      carried.set(roleId, role.active)
    }
    return {
      units: yield* access.grants.standing(principal.tenantId, principal.userId),
      roles: standing.map((row) => {
        const shaped = toGrantShape(row)
        const codes = carried.get(row.roleId) ?? []
        return {
          grantId: shaped.id,
          roleName: shaped.roleName,
          target: shaped.target,
          resource: shaped.resource,
          validFrom: shaped.validFrom,
          validUntil: shaped.validUntil,
          allPermissions: catalog.length > 0 && codes.length >= catalog.length,
          permissions: codes.flatMap((code) => said.get(code) ?? []),
        }
      }),
    }
  }),

  getUserEffectivePermissions: Effect.fn('access.getUserEffectivePermissions.handler')(function* ({
    params,
    query,
  }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.authorization.inspect')
    const locale = yield* requestLocale
    const explained = yield* access.diagnostics.explain(
      principal.tenantId,
      params.userId,
      query.orgNodeId,
    )
    return {
      permissions: explained.map((one) => ({
        ...one,
        name: render(one.name, { locale }),
        group: one.group === null ? null : render(one.group, { locale }),
      })),
    }
  }),

  evaluateAccess: Effect.fn('access.evaluateAccess.handler')(function* ({ payload }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.authorization.inspect')
    return yield* access.diagnostics.evaluate(principal.tenantId, payload)
  }),

  getRolePlaces: Effect.fn('access.getRolePlaces.handler')(function* ({ params }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    const scope = yield* access.grantScopeFor(principal)
    if (
      !scope.tenantGrants.manage &&
      !scope.manage.tenantWide &&
      scope.manage.anchors.length === 0
    ) {
      return yield* new AccessDenied({ reason: 'cannot give roles' })
    }
    return {
      units: yield* access.grants.places(
        principal.tenantId,
        params.roleId,
        scope,
        yield* requestLocale,
      ),
    }
  }),

  giveRole: Effect.fn('access.giveRole.handler')(function* ({ payload }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    return yield* access.grants.giveMany(
      principal.tenantId,
      { ...payload, validUntil: instantOf(payload.validUntil) },
      principal,
    )
  }),

  takeRolesBack: Effect.fn('access.takeRolesBack.handler')(function* ({ payload }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* access.grants.revokeMany(principal.tenantId, payload.grantIds, principal, (tenantId) =>
      rbac.assertTenantKeepsAdministrator(tenantId),
    )
    return { ok: true as const }
  }),

  setRoleGrantTerms: Effect.fn('access.setRoleGrantTerms.handler')(function* ({ payload }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    yield* access.grants.setTerm(
      principal.tenantId,
      payload.grantIds,
      instantOf(payload.validUntil),
      principal,
    )
    return { ok: true as const }
  }),
})
