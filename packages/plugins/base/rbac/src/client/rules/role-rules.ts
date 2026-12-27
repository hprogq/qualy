import type { ApiResult } from '@qualy/web-runtime/api'
import type { accessApi } from '../api.ts'

// What every role is, as one reading, and what changes of it come to.

export type RoleRules = ApiResult<typeof accessApi, 'access', 'getRoleRules'>
export type Role = RoleRules['roles'][number]
export type RuleChanges = Parameters<
  import('@qualy/web-runtime/api').ClientOf<typeof accessApi>['access']['changeRoleRules']
>[0]['payload']

export const NO_CHANGES: RuleChanges = {
  permissions: { allow: [], forbid: [] },
  userTypes: { allow: [], forbid: [], everybody: [] },
  orgTypes: { allow: [], forbid: [], everywhere: [] },
  appointments: { allow: [], forbid: [] },
}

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
