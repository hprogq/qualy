import { Schema } from 'effect'

// Errors shared by settings and user notices.

/** the notice the person confirmed is not the one this deployment would show now */
export class LlmTenantNoticeChanged extends Schema.TaggedError<LlmTenantNoticeChanged>()(
  'LLM_TENANT_NOTICE_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'LlmTenantNoticeChanged' },
) {}

/** models cannot be turned on here: no feature, no model, or no operator to name */
export class LlmTenantUnavailable extends Schema.TaggedError<LlmTenantUnavailable>()(
  'LLM_TENANT_UNAVAILABLE',
  {},
  { httpApiStatus: 409, identifier: 'LlmTenantUnavailable' },
) {}

/** one of the details written into the notice will not do */
export class LlmTenantDetailsInvalid extends Schema.TaggedError<LlmTenantDetailsInvalid>()(
  'LLM_TENANT_DETAILS_INVALID',
  { field: Schema.Literals(['legalName', 'department', 'contact']) },
  { httpApiStatus: 400, identifier: 'LlmTenantDetailsInvalid' },
) {}

export class LlmTenantConfirmationNotFound extends Schema.TaggedError<LlmTenantConfirmationNotFound>()(
  'LLM_TENANT_CONFIRMATION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'LlmTenantConfirmationNotFound' },
) {}

/** nobody of that id, or nobody the one who asks may read */
export class LlmPersonNotFound extends Schema.TaggedError<LlmPersonNotFound>()(
  'LLM_PERSON_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'LlmPersonNotFound' },
) {}
