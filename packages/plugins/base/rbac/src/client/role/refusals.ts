import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import type { ApiError } from '@qualy/web-runtime/api'
import * as m from '#messages'
import { accessApi } from '../api.ts'

export type RoleFailure = ApiError<
  typeof accessApi,
  'access',
  | 'updateRole'
  | 'setRolePermissions'
  | 'setRoleEligibility'
  | 'setRoleGrantableRoles'
  | 'setRoleStatus'
  | 'deleteRole'
>

/** why a change of a role was refused, in words */
export const sayRoleFailure = (error: UseCaseApiFailure<RoleFailure>): string => {
  switch (error._tag) {
    case 'GRANT_STRANDED':
      return m.error_grantStranded({ assignmentCount: error.grantCount })
    case 'LAST_ADMINISTRATOR':
      return m.error_lastAdministrator()
    case 'PERMISSION_NOT_FOUND':
      return m.error_permissionNotFound({ count: error.permissions.length })
    case 'ROLE_ANCHOR_MISMATCH':
      return m.error_roleAnchorMismatch()
    case 'ROLE_APPOINTMENT_INVALID':
      return m.error_roleAppointmentInvalid({ reason: error.reason })
    case 'ROLE_CONFLICT':
      return m.error_roleConflict()
    case 'ROLE_ESCALATION_REFUSED':
      return m.error_roleEscalationRefused({ count: error.permissions.length })
    case 'ROLE_HAS_GRANT_HISTORY':
      return m.error_roleHasGrantHistory()
    case 'ROLE_INCOMPLETE':
      return m.error_roleIncomplete({ missing: error.missing.join(', ') })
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
      return m.error_roleTargetMismatch({ count: error.permissions.length })
    case 'ROLE_USER_TYPE_NOT_FOUND':
      return m.error_roleUserTypeNotFound()
    case 'ROLE_VERSION_CONFLICT':
      return m.error_roleVersionConflict()
    default:
      return assertNever(error)
  }
}
