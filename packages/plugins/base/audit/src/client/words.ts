import type { AuditActView } from '../api.ts'
import * as m from '#messages'

// What the trail says of itself: who did it, what became of it.

const REASONS: Readonly<Record<string, () => string>> = {
  success: m.outcome_success,
  denied: m.outcome_denied,
  failure: m.outcome_failure,
  'invalid-credentials': m.reason_invalidCredentials,
  'binding-not-found': m.reason_bindingNotFound,
  'user-not-found': m.reason_userNotFound,
  'user-disabled': m.reason_userDisabled,
  'user-deleted': m.reason_userDeleted,
  'user-type-disabled': m.reason_userTypeDisabled,
  'tenant-disabled': m.reason_tenantDisabled,
  'external-rejected': m.reason_externalRejected,
  'external-unavailable': m.reason_externalUnavailable,
  'external-invalid': m.reason_externalInvalid,
  'provider-unavailable': m.reason_providerUnavailable,
  'audience-excluded': m.reason_audienceExcluded,
}

/** how something ended; a reason nobody has words for is said as it was kept */
export const endedWord = (ended: string): string => REASONS[ended]?.() ?? ended

/** how it ended as the column holds it: that it went through, or why it did not */
export const endedOf = ({
  outcome,
  reasonCode,
}: Pick<AuditActView, 'outcome' | 'reasonCode'>): string =>
  outcome === 'success' ? 'success' : (reasonCode ?? outcome)

export const actorWord = ({ kind, name }: AuditActView['actor']): string =>
  name ?? (kind === 'anonymous' ? m.actor_anonymous() : m.actor_system())

export const actWord = ({ actionName, actionCode }: AuditActView): string =>
  actionName ?? actionCode
