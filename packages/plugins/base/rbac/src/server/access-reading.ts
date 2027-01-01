import { Effect } from 'effect'
import type { withDatabase } from '@qualy/plugin-database/server'
import type { AccessReading, HeldAt } from '@qualy/rbac-contract/reading'
import { AccessDenied, type Rbac } from '@qualy/rbac-contract/effect'
import type { GrantScope } from './grants/rows.ts'
import type { Access } from './index.ts'

// Who holds what and why, for whoever tells of it elsewhere than on its pages
// (`AccessReading` in the contract). The same permission is asked here as
// there, and what comes back is trimmed by the same reach.

const at = (
  unit: { readonly id: string | null; readonly name: string | null },
  coverage: 'self' | 'subtree' | null,
): HeldAt => ({
  unit: unit.id === null ? null : { id: unit.id, name: unit.name ?? '' },
  below: unit.id === null || coverage === 'subtree',
})
const readsNowhere = ({ read, tenantGrants }: GrantScope) =>
  !read.tenantWide && read.anchors.length === 0 && !tenantGrants.read

export const accessReadingOf = (
  { grants, roles, diagnostics, grantScopeFor }: typeof Access.Service,
  rbac: Pick<typeof Rbac.Service, 'require' | 'listPermissions' | 'getRolePermissions'>,
  withDb: Effect.Success<typeof withDatabase>,
): typeof AccessReading.Service => {
  /** each permission somebody has from any role in force, with where it is from */
  const everythingOf = Effect.fnUntraced(function* (tenantId: string, userId: string) {
    const now = Date.now()
    const held = (yield* grants.held(tenantId, userId)).filter(
      ({ scoped, validFrom }) =>
        !scoped && (validFrom == null || new Date(validFrom).getTime() <= now),
    )
    const carried = new Map(
      yield* Effect.forEach(new Set(held.map(({ roleId }) => roleId)), (roleId) =>
        Effect.map(
          rbac.getRolePermissions(tenantId, roleId),
          (codes) => [roleId, new Set(codes)] as const,
        ),
      ),
    )
    return (yield* rbac.listPermissions()).flatMap(({ code, name, group, target }) => {
      const from = held.filter(
        ({ roleId, orgNodeId }) =>
          // one of the whole institution only ever comes from a role held for all of it
          carried.get(roleId)?.has(code) === true && (target === 'org-node' || orgNodeId === null),
      )
      return from.length === 0
        ? []
        : [
            {
              code,
              name,
              group: group ?? null,
              from: from.map(({ roleName, orgNodeId, orgNodeName, coverage }) => ({
                role: roleName,
                ...at({ id: orgNodeId, name: orgNodeName }, coverage),
              })),
            },
          ]
    })
  })
  return {
    roles: Effect.fn('AccessReading.roles')(function* (as) {
      yield* rbac.require(as, 'iam.role.read')
      const catalog = new Map((yield* rbac.listPermissions()).map((one) => [one.code, one]))
      const { roles: all } = yield* roles.rules(as.tenantId, as)
      return all.map(({ role, permissions, people }) => ({
        id: role.id,
        name: role.name,
        disabled: role.status !== 'active',
        people,
        permissions: permissions.active.flatMap((code) => {
          const known = catalog.get(code)
          return known ? [{ name: known.name, group: known.group ?? null }] : []
        }),
      }))
    }),
    holders: Effect.fn('AccessReading.holders')(function* (as, { roleId, unitId, userId }, page) {
      const scope = yield* grantScopeFor(as)
      if (readsNowhere(scope)) return { items: [], total: 0, page: 1 }
      const found = yield* grants.page(
        as.tenantId,
        {
          ...(roleId === undefined ? {} : { roleId }),
          ...(unitId === undefined ? {} : { under: unitId }),
          ...(userId === undefined ? {} : { userId }),
        },
        scope,
        { page: page.page, limit: page.pageSize },
      )
      return {
        total: found.total,
        page: found.page,
        items: found.rows.map((row) => ({
          ...at({ id: row.orgNodeId, name: row.orgNodeName }, row.coverage),
          person: { id: row.userId, name: row.userDisplayName },
          role: { id: row.roleId, name: row.roleName },
          scoped: row.scoped,
          until: row.validUntil == null ? null : new Date(row.validUntil).getTime(),
        })),
      }
    }),
    duties: Effect.fn('AccessReading.duties')(function* (as, unitId) {
      const scope = yield* grantScopeFor(as)
      if (!scope.read.tenantWide && scope.read.anchors.length === 0)
        return yield* new AccessDenied({ reason: 'cannot read role grants' })
      return (yield* grants.over(as.tenantId, unitId, scope)).map(
        ({ role, unit, holders, total }) => ({
          role,
          unit: unit.name,
          holders: holders.map(({ displayName }) => displayName),
          total,
        }),
      )
    }),
    dutiesBelow: Effect.fn('AccessReading.dutiesBelow')(function* (as, unitId) {
      const scope = yield* grantScopeFor(as)
      if (!scope.read.tenantWide && scope.read.anchors.length === 0)
        return yield* new AccessDenied({ reason: 'cannot read role grants' })
      const told = new Map<string, { name: string; people: Set<string>; units: Set<string> }>()
      for (const row of yield* grants.list(as.tenantId, { under: unitId }, scope)) {
        if (row.orgNodeId === null || row.orgNodeId === unitId || row.scoped) continue
        if (row.roleStatus !== 'active') continue
        const duty = told.get(row.roleId) ?? {
          name: row.roleName,
          people: new Set(),
          units: new Set(),
        }
        duty.people.add(row.userId)
        duty.units.add(row.orgNodeId)
        told.set(row.roleId, duty)
      }
      return [...told].map(([id, { name, people, units }]) => ({
        role: { id, name },
        people: people.size,
        units: units.size,
      }))
    }),
    explain: Effect.fn('AccessReading.explain')(
      function* (as, userId, unitId) {
        yield* rbac.require(as, 'iam.authorization.inspect')
        const found = yield* withDb(diagnostics.explain(as.tenantId, userId, unitId))
        // Of no unit in particular a diagnosis has only what is held for the
        // whole institution. What they hold at units is told as well, with where.
        if (unitId === undefined) return yield* everythingOf(as.tenantId, userId)
        return found.map(({ code, name, group, sources }) => ({
          code,
          name,
          group,
          from: sources.map(({ roleName, target }) => ({
            role: roleName,
            ...(target.kind === 'tenant'
              ? at({ id: null, name: null }, null)
              : at({ id: target.orgNodeId, name: target.orgNodeName }, target.coverage)),
          })),
        }))
      },
      Effect.catchTags({
        GRANT_USER_NOT_FOUND: () => Effect.succeed(null),
        GRANT_NODE_NOT_FOUND: () => Effect.succeed(null),
      }),
    ),
  }
}
