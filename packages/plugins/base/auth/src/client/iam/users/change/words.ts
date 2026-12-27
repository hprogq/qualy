import type { Effect } from 'effect'
import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { authApi } from '../../../api.ts'
import * as m from '#messages'

type Calls = ClientOf<typeof authApi>['identity']
type Failure = UseCaseApiFailure<Effect.Error<ReturnType<Calls['changePeople']>>>
type UpdateFailure = UseCaseApiFailure<Effect.Error<ReturnType<Calls['updateUser']>>>
type Refusal = Extract<Failure, { _tag: 'PEOPLE_REFUSED' }>['refusals'][number]['refusal']

/** why somebody cannot be changed so */
export const refusalWords = (refusal: Refusal): string => {
  switch (refusal) {
    case 'gone':
      return m.change_gone()
    case 'system':
      return m.change_system()
    case 'authority':
      return m.change_authority()
    case 'placement':
      return m.change_placement()
    case 'roles':
      return m.change_roles()
  }
}

/** why nobody was */
export const changeRefusalWords = (error: Exclude<Failure, { _tag: 'PEOPLE_REFUSED' }>): string => {
  switch (error._tag) {
    case 'LAST_ADMINISTRATOR':
      return m.error_lastAdministrator()
    case 'USER_PLACEMENT_NOT_FOUND':
      return m.error_userPlacementNotFound()
    case 'USER_TYPE_DISABLED':
      return m.error_userTypeDisabled()
    case 'USER_TYPE_NOT_FOUND':
      return m.error_userTypeNotFound()
    default:
      return assertNever(error)
  }
}

/** why what somebody is called or known by could not be changed */
export const updateRefusalWords = (error: UpdateFailure): string => {
  switch (error._tag) {
    case 'AUTH_DEMO_ACCOUNT_LOCKED':
      return m.error_demoAccountLocked()
    case 'AUTH_REAUTHENTICATION_REQUIRED':
      return m.error_reauthenticationRequired()
    case 'GRANT_INCOMPATIBLE':
      return m.error_grantIncompatible({ grantCount: error.grantCount })
    case 'LAST_ADMINISTRATOR':
      return m.error_lastAdministrator()
    case 'SYSTEM_ACCOUNT_PROTECTED':
      return m.error_systemAccountProtected()
    case 'USER_CONFLICT':
      return m.error_userConflict()
    case 'USER_EMAIL_CONFLICT':
      return m.error_userEmailConflict()
    case 'USER_PLACEMENT_NOT_FOUND':
      return m.error_userPlacementNotFound()
    case 'USER_TYPE_DISABLED':
      return m.error_userTypeDisabled()
    case 'USER_TYPE_NOT_FOUND':
      return m.error_userTypeNotFound()
    case 'USER_TYPE_PLACEMENT_NOT_ALLOWED':
      return m.error_userTypePlacementNotAllowed()
    case 'USER_VERSION_CONFLICT':
      return m.error_userVersionConflict()
    default:
      return assertNever(error)
  }
}
