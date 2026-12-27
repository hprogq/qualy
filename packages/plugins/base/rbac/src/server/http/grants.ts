import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { requestLocale } from '@qualy/api-kit/locale'
import { BadRequest, cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { render } from '@qualy/text'
import { GrantUserNotFound } from '../errors.ts'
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
  getRoleGrantOptions: Effect.fn('access.getRoleGrantOptions.handler')(function* ({ query }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    // the two shapes of the question, checked rather than repaired: a
    // node without a stated coverage is a caller bug, and answering it
    // with a silent "self" hid exactly that bug
    if (query.target === 'tenant' && (query.orgNodeId ?? query.coverage) !== undefined) {
      return yield* new BadRequest({ message: 'a tenant target names no node' })
    }
    if (query.target === 'org-node' && (!query.orgNodeId || !query.coverage)) {
      return yield* new BadRequest({ message: 'an org target names its node and coverage' })
    }
    const target =
      query.target === 'tenant'
        ? ({ kind: 'tenant' } as const)
        : ({
            kind: 'org-node',
            orgNodeId: query.orgNodeId!,
            coverage: query.coverage!,
          } as const)
    // Where the reader may not give authority of this reach, that is the
    // whole answer: it is the same for every office, and naming offices
    // one by one would put it as "you cannot appoint these", which is
    // not what stands in the way. Asked before the person is looked up,
    // as the write asks it, so somebody who administers no grants here
    // learns nothing about who is there.
    const reach = yield* access.grants.reach(principal, target)
    if (reach !== 'within') return { reach, holder: null, roles: [], refused: [] }
    const considered = yield* access.grants.options(
      principal.tenantId,
      { userId: query.userId, target },
      principal,
    )
    const displayName = yield* access.grants.holder(principal.tenantId, query.userId)
    if (displayName === null) return yield* new GrantUserNotFound()
    return {
      reach,
      holder: { displayName },
      roles: considered
        .filter((role) => role.refusal === null)
        .map(({ id, code, name, kind, administrator }) => ({
          id,
          code,
          name,
          kind,
          administrator,
        })),
      // the offices the reader could fill, that do not fit this person
      // or this place, each with why, and the ones the reader holds
      // without being the one to fill them or that are closed to new
      // grants; an office neither held nor theirs to fill is no part of
      // their question and is left out
      refused: considered.flatMap((role) =>
        role.refusal === null || (role.refusal === 'authority' && !role.held)
          ? []
          : [
              {
                id: role.id,
                code: role.code,
                name: role.name,
                kind: role.kind,
                refusal: role.refusal,
              },
            ],
      ),
    }
  }),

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
    const names = new Map(
      catalog.map((definition) => [definition.code, render(definition.name, { locale })]),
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
          permissions: codes.flatMap((code) => {
            const name = names.get(code)
            return name === undefined ? [] : [{ code, name }]
          }),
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
      permissions: explained.map((one) => ({ ...one, name: render(one.name, { locale }) })),
    }
  }),

  evaluateAccess: Effect.fn('access.evaluateAccess.handler')(function* ({ payload }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    yield* rbac.require(principal, 'iam.authorization.inspect')
    return yield* access.diagnostics.evaluate(principal.tenantId, payload)
  }),

  createRoleGrant: Effect.fn('access.createRoleGrant.handler')(function* ({ payload }) {
    const access = yield* Access
    const principal = yield* CurrentUser
    // every check lives in the service, on the locked connection: which
    // grants this caller may touch, which role, whether the person is
    // eligible, and how much power the role carries
    return {
      id: yield* access.grants.grant(
        principal.tenantId,
        {
          userId: payload.userId,
          roleId: payload.roleId,
          target: payload.target,
          validUntil: instantOf(payload.validUntil),
        },
        principal,
      ),
    }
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

  deleteRoleGrant: Effect.fn('access.deleteRoleGrant.handler')(function* ({ params }) {
    const access = yield* Access
    const rbac = yield* Rbac
    const principal = yield* CurrentUser
    // not orDie: revoking the last administrator's grant is a declared 409
    // on this endpoint, and a defect would answer 500 with no code
    yield* access.grants.revoke(principal.tenantId, params.grantId, principal, (tenantId) =>
      rbac.assertTenantKeepsAdministrator(tenantId),
    )
    return { ok: true as const }
  }),
})
