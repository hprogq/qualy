import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import type { authApi } from '../../api.ts'

// Every kind of person with its rules, as one reading, and what is asked of it.

export type TypeRules = ApiResult<typeof authApi, 'identity', 'getUserTypeRules'>
export type UserType = TypeRules['userTypes'][number]
export type WayIn = TypeRules['ways'][number]
export type RuleChanges = Parameters<
  ClientOf<typeof authApi>['identity']['changeUserTypeRules']
>[0]['payload']

/** the kinds in use some people of which have no way in */
export const shutIn = (userTypes: readonly UserType[]) =>
  userTypes.filter(({ status, states }) => status === 'active' && states.shut > 0)

/** the states an account may be in, the ones that need nobody first */
export const STATES = ['active', 'never', 'shut', 'disabled'] as const

/** whether people of a kind may stand at a kind of unit */
export const standsAt = (type: UserType, orgTypeId: string) => {
  const { placementPolicy: policy } = type
  if (policy.mode === 'unrestricted') return true
  // the account a tenant is recovered with stands at the top of it, always
  if (policy.mode === 'tenant-root') return peopleAt(type, orgTypeId) > 0
  return policy.orgTypeIds.includes(orgTypeId)
}

export const peopleAt = (type: UserType, orgTypeId: string) =>
  type.standing.find((one) => one.orgTypeId === orgTypeId)?.people ?? 0

export const takes = (way: WayIn, userTypeId: string) =>
  way.everybody || way.userTypeIds.includes(userTypeId)

/** how many people of a kind the way in could tell apart, were it open to them */
export const foundBy = (way: WayIn, type: UserType) =>
  way.by === 'email'
    ? type.withEmail
    : way.by === 'businessNo'
      ? type.withNumber
      : (way.people.find((one) => one.userTypeId === type.id)?.bound ?? 0)

export const signedInBy = (way: WayIn, userTypeId: string) =>
  way.people.find((one) => one.userTypeId === userTypeId)?.signedIn ?? 0
