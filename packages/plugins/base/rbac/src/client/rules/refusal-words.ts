import type { Effect } from 'effect'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { accessApi } from '../api.ts'
import * as m from '#messages'

type Calls = ClientOf<typeof accessApi>['access']
/** every way a change of what a role is gets refused; a new one does not compile until it is worded */
export type RoleRefusal = UseCaseApiFailure<
  Effect.Error<
    ReturnType<
      Calls['changeRoleRules' | 'createRole' | 'updateRole' | 'setRoleStatus' | 'deleteRole']
    >
  >
>

export const roleRefusalWords = (refusal: RoleRefusal): string => {
  switch (refusal._tag) {
    case 'GRANT_STRANDED':
      return m.error_grantStranded({ assignmentCount: refusal.grantCount })
    case 'LAST_ADMINISTRATOR':
      return m.error_lastAdministrator()
    case 'PERMISSION_NOT_FOUND':
      return m.error_permissionNotFound({ count: refusal.permissions.length })
    case 'ROLE_ANCHOR_MISMATCH':
      return m.error_roleAnchorMismatch()
    case 'ROLE_APPOINTMENT_INVALID':
      return m.error_roleAppointmentInvalid({ reason: refusal.reason })
    case 'ROLE_CONFLICT':
      return m.error_roleConflict()
    case 'ROLE_ESCALATION_REFUSED':
      return m.error_roleEscalationRefused({ count: refusal.permissions.length })
    case 'ROLE_HAS_GRANT_HISTORY':
      return m.error_roleHasGrantHistory()
    case 'ROLE_INCOMPLETE':
      return m.error_roleIncomplete()
    case 'ROLE_IS_SYSTEM':
      return m.error_roleIsSystem()
    case 'ROLE_NEEDS_ELIGIBILITY':
      return m.error_roleNeedsEligibility()
    case 'ROLE_NOT_DRAFT':
      return m.error_roleNotDraft()
    case 'ROLE_NOT_FOUND':
      return m.error_roleNotFound()
    case 'ROLE_ORG_TYPE_NOT_FOUND':
      return m.error_roleOrgTypeNotFound()
    case 'ROLE_TARGET_MISMATCH':
      return m.error_roleTargetMismatch({ count: refusal.permissions.length })
    case 'ROLE_USER_TYPE_NOT_FOUND':
      return m.error_roleUserTypeNotFound()
    case 'ROLE_VERSION_CONFLICT':
      return m.error_roleVersionConflict()
  }
}
