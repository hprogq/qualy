import type { Effect } from 'effect'
import { selectKey } from '@qualy/i18n-contract'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import type { accessApi } from '../api.ts'
import * as m from '#messages'

type Calls = ClientOf<typeof accessApi>['access']
/** every way giving a role, taking it back or dating it gets refused */
export type GrantRefusal = UseCaseApiFailure<
  Effect.Error<ReturnType<Calls['giveRole' | 'takeRolesBack' | 'setRoleGrantTerms']>>
>
/** why one person cannot be given a role there */
export type WhyNot = ApiResult<
  typeof accessApi,
  'access',
  'getRoleGrantOptions'
>['refused'][number]['refusal']

export const whyNotWords = (why: WhyNot): string => {
  switch (why) {
    case 'authority':
      return m.why_authority()
    case 'closed':
      return m.why_closed()
    case 'org-type':
      return m.why_orgType()
    case 'person-disabled':
      return m.why_personDisabled()
    case 'self-escalation':
      return m.why_selfEscalation()
    case 'unavailable':
      return m.why_unavailable()
    case 'user-type':
      return m.why_userType()
  }
}

export const grantRefusalWords = (refusal: GrantRefusal): string => {
  switch (refusal._tag) {
    case 'GRANTS_REFUSED':
      return m.role_refused({ count: refusal.refusals.length })
    case 'GRANT_ESCALATION_REFUSED':
      return m.error_grantEscalationRefused()
    case 'GRANT_EXISTS':
      return m.error_grantExists()
    case 'GRANT_NODE_NOT_FOUND':
      return m.error_grantNodeNotFound()
    case 'GRANT_NOT_ELIGIBLE':
      return m.error_grantNotEligible({ reason: selectKey(refusal.reason) })
    case 'GRANT_NOT_FOUND':
      return m.error_grantNotFound()
    case 'GRANT_RESOURCE_BOUND':
      return m.error_grantResourceBound({ namespace: refusal.namespace, type: refusal.type })
    case 'GRANT_RULE_REFUSED':
      return m.error_grantRuleRefused()
    case 'GRANT_TERM_INVALID':
      return refusal.reason === 'own' ? m.error_grantTermOwn() : m.error_grantTermPast()
    case 'GRANT_USER_NOT_FOUND':
      return m.error_grantUserNotFound()
    case 'LAST_ADMINISTRATOR':
      return m.error_lastAdministrator()
    case 'ROLE_NOT_FOUND':
      return m.error_roleNotFound()
    case 'TENANT_ADMIN_REQUIRED':
      return m.error_tenantAdminRequired()
  }
}
