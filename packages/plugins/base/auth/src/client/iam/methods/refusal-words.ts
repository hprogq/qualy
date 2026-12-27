import type { Effect } from 'effect'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { authApi } from '../../api.ts'
import * as m from '#messages'

type Calls = ClientOf<typeof authApi>['identity']
/** every way a change of a door gets refused; a new one does not compile until it is worded */
export type DoorRefusal = UseCaseApiFailure<
  Effect.Error<
    ReturnType<
      Calls[
        | 'createAuthProvider'
        | 'updateAuthProvider'
        | 'setAuthProviderStatus'
        | 'setAuthProviderAudience'
        | 'setAuthProviderOrder'
        | 'setRecommendedAuthProvider'
        | 'deleteAuthProvider'
        | 'deleteAuthProviderSecret'
        | 'tryAuthProvider']
    >
  >
>

export const doorRefusalWords = (refusal: DoorRefusal): string => {
  switch (refusal._tag) {
    case 'AUTH_FLOW_REJECTED':
      return m.trial_unread()
    case 'AUTH_METHOD_UNAVAILABLE':
      return m.trial_unfinished()
    case 'AUTH_PROVIDER_ARRANGEMENT_INVALID':
      return m.error_providerArrangementInvalid()
    case 'AUTH_PROVIDER_CONFIG_INCOMPLETE':
      return m.error_providerConfigIncomplete()
    case 'AUTH_PROVIDER_CONFIG_INVALID':
      return m.error_providerConfigInvalid()
    case 'AUTH_PROVIDER_CONFLICT':
      return m.error_providerConflict()
    case 'AUTH_PROVIDER_IDENTITY_NAMESPACE_IN_USE':
      return m.error_providerIdentityNamespaceInUse()
    case 'AUTH_PROVIDER_IS_SYSTEM':
      return m.error_providerIsSystem()
    case 'AUTH_PROVIDER_KIND_UNAVAILABLE':
      return m.error_providerKindUnavailable()
    case 'AUTH_PROVIDER_NOT_FOUND':
      return m.error_providerNotFound()
    case 'AUTH_PROVIDER_VERSION_CONFLICT':
      return m.error_providerVersionConflict()
    case 'RECOVERY_CHANNEL_REQUIRED':
      return m.error_recoveryChannelRequired()
    case 'USER_TYPE_NOT_FOUND':
      return m.error_userTypeNotFound()
  }
}

/** what a sign-in failed for, as it is kept with every attempt */
const REASONS: Readonly<Record<string, () => string>> = {
  'invalid-credentials': m.signInReason_invalidCredentials,
  'binding-not-found': m.signInReason_bindingNotFound,
  'user-not-found': m.signInReason_userNotFound,
  'user-disabled': m.signInReason_userDisabled,
  'user-deleted': m.signInReason_userDeleted,
  'user-type-disabled': m.signInReason_userTypeDisabled,
  'tenant-disabled': m.signInReason_tenantDisabled,
  'external-rejected': m.signInReason_externalRejected,
  'external-unavailable': m.signInReason_externalUnavailable,
  'external-invalid': m.signInReason_externalInvalid,
  'provider-unavailable': m.signInReason_providerUnavailable,
  'audience-excluded': m.signInReason_audienceExcluded,
}
export const signInReasonWords = (reason: string): string =>
  REASONS[reason]?.() ?? m.signInReason_other()
