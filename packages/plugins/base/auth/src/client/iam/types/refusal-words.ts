import type { Effect } from 'effect'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { authApi } from '../../api.ts'
import * as m from '#messages'

type Calls = ClientOf<typeof authApi>['identity']
/** every way a change of a kind of person gets refused; a new one does not compile until it is worded */
export type TypeRefusal = UseCaseApiFailure<
  Effect.Error<
    ReturnType<
      Calls[
        | 'createUserType'
        | 'updateUserType'
        | 'setUserTypeStatus'
        | 'deleteUserType'
        | 'changeUserTypeRules']
    >
  >
>

export const typeRefusalWords = (refusal: TypeRefusal): string => {
  switch (refusal._tag) {
    case 'AUTH_PROVIDER_NOT_FOUND':
      return m.error_providerNotFound()
    case 'RECOVERY_CHANNEL_REQUIRED':
      return m.error_recoveryChannelRequired()
    case 'USER_TYPE_CONFLICT':
      return m.error_userTypeConflict()
    case 'USER_TYPE_IN_USE':
      return m.error_userTypeInUse({ userCount: refusal.userCount })
    case 'USER_TYPE_IS_SYSTEM':
      return m.error_userTypeIsSystem()
    case 'USER_TYPE_LAST_FOR_ROLE':
      return m.error_userTypeLastForRole({ roleCount: refusal.roleCount })
    case 'USER_TYPE_NEEDS_ORG_TYPE':
      return m.error_userTypeNeedsOrgType()
    case 'USER_TYPE_NOT_FOUND':
      return m.error_userTypeNotFound()
    case 'USER_TYPE_ORG_TYPE_NOT_FOUND':
      return m.error_userTypeOrgTypeNotFound()
    case 'USER_TYPE_PLACEMENT_IN_USE':
      return m.error_userTypePlacementInUse({ userCount: refusal.userCount })
    case 'USER_TYPE_REFERENCED':
      return m.error_userTypeReferenced()
    case 'USER_TYPE_VERSION_CONFLICT':
      return m.error_userTypeVersionConflict()
  }
}
