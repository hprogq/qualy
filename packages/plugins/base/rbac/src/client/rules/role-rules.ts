import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import type { accessApi } from '../api.ts'

// What every role is, as one reading, and what changes of it come to.

export type RoleRules = ApiResult<typeof accessApi, 'access', 'getRoleRules'>
export type Role = RoleRules['roles'][number]
export type RoleKind = Role['kind']
export type Permission = ApiResult<
  typeof accessApi,
  'access',
  'listPermissions'
>['permissions'][number]
export type RuleChanges = Parameters<
  ClientOf<typeof accessApi>['access']['changeRoleRules']
>[0]['payload']

export const NO_CHANGES: RuleChanges = {
  permissions: { allow: [], forbid: [] },
  userTypes: { allow: [], forbid: [], everybody: [] },
  orgTypes: { allow: [], forbid: [], everywhere: [] },
  appointments: { allow: [], forbid: [] },
}

/** what lets the holders of a role give others to somebody, by the kind of role it is */
export const APPOINTS_BY = {
  tenant: 'iam.tenant-grant.manage',
  org: 'iam.grant.manage',
} as const satisfies Record<RoleKind, string>

/** the permissions a role of a kind can carry, the largest group of them first */
export const permissionsFor = (all: readonly Permission[], kind: RoleKind) => {
  const mine = all.filter(({ target }) => (target === 'tenant') === (kind === 'tenant'))
  const many = new Map<string, number>()
  for (const { groupKey } of mine) many.set(groupKey ?? '', (many.get(groupKey ?? '') ?? 0) + 1)
  return mine.toSorted((a, b) => {
    const [one, other] = [a.groupKey ?? '', b.groupKey ?? '']
    return one === other ? 0 : many.get(other)! - many.get(one)! || one.localeCompare(other, 'en')
  })
}

export const carries = (role: Role, code: string) =>
  role.holdsEveryPermission || role.permissions.includes(code)

/** whether people of a kind may hold the role */
export const holdable = (role: Role, userTypeId: string) =>
  role.holderPolicy.mode === 'unrestricted' || role.holderPolicy.userTypeIds.includes(userTypeId)

/** whether the role may be held at a kind of unit; one of the whole tenant is held at none */
export const placeable = (role: Role, orgTypeId: string) =>
  role.anchorPolicy !== null &&
  (role.anchorPolicy.mode === 'unrestricted' || role.anchorPolicy.orgTypeIds.includes(orgTypeId))

/** how many people hold it of one kind, or at one kind of unit */
export const peopleOf = (kinds: Role['byUserType'], id: string) =>
  kinds.find((one) => one.id === id)?.people ?? 0

/** a role whose rules are its own: the one of the whole tenant is what it is */
export const isKept = (role: Role) => role.systemKey !== null || role.holdsEveryPermission

/** what a role still has to be told before it can be put into use */
export const lacks = (role: Role) => ({
  permissions: !role.holdsEveryPermission && role.permissions.length === 0,
  userTypes: role.holderPolicy.mode === 'allow-list' && role.holderPolicy.userTypeIds.length === 0,
  orgTypes: role.anchorPolicy?.mode === 'allow-list' && role.anchorPolicy.orgTypeIds.length === 0,
})
