import { Schema } from 'effect'

// What the tenant switch's api can answer instead of doing as asked.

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

/** the details of a confirmation in effect can be updated only while models are on under it */
export class LlmTenantNotEnabled extends Schema.TaggedError<LlmTenantNotEnabled>()(
  'LLM_TENANT_NOT_ENABLED',
  {},
  { httpApiStatus: 409, identifier: 'LlmTenantNotEnabled' },
) {}

export class LlmTenantConfirmationNotFound extends Schema.TaggedError<LlmTenantConfirmationNotFound>()(
  'LLM_TENANT_CONFIRMATION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'LlmTenantConfirmationNotFound' },
) {}
