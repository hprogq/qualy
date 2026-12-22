import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { BadRequest, boundedText, pageOf, pageQuery, uuidInput } from '@qualy/api-kit/schema'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import {
  LlmTenantConfirmationNotFound,
  LlmTenantDetailsInvalid,
  LlmTenantNotEnabled,
  LlmTenantNoticeChanged,
  LlmTenantUnavailable,
} from './tenant-errors.ts'

// The tenant switch, as definitions only. Paths are frozen.
//
// Every endpoint answers to `llm.tenant.manage`: the switch, its notice and
// its history are the administrators' business. Turning models on takes the
// digest of the notice the person read, so what is kept is what was shown.

const details = Schema.Struct({
  legalName: boundedText(200),
  department: boundedText(200),
  contact: boundedText(200),
})

const digest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

const notice = Schema.Struct({
  title: Schema.String,
  version: Schema.String,
  intro: Schema.String,
  sampleNote: Schema.NullOr(Schema.String),
  facts: Schema.Array(Schema.Struct({ label: Schema.String, lines: Schema.Array(Schema.String) })),
  sections: Schema.Array(
    Schema.Struct({ heading: Schema.String, paragraphs: Schema.Array(Schema.String) }),
  ),
  declaration: Schema.String,
})

const confirmationSummary = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['enable', 'reconfirm', 'update']),
  termsVersion: Schema.String,
  locale: Schema.String,
  confirmedAt: Schema.String,
  confirmedBy: Schema.Struct({ userId: Schema.String, displayName: Schema.String }),
  endedAt: Schema.NullOr(Schema.String),
  endReason: Schema.NullOr(Schema.Literals(['disabled', 'superseded'])),
})

export const tenantView = Schema.Struct({
  state: Schema.Literals(['off', 'on', 'needs-confirmation']),
  environment: Schema.Literals(['production', 'development']),
  /** some facts the notice would show are examples, which only development allows */
  sample: Schema.Boolean,
  /** why it cannot be turned on here; empty when it can */
  blockers: Schema.Array(Schema.Literals(['no-features', 'unconfigured', 'operator-missing'])),
  current: Schema.NullOr(confirmationSummary),
  /** what the last confirmation said, or the tenant's display name, to start the form from */
  prefill: details,
})

export const llmApiGroup = HttpApiGroup.make('llm')
  .add(
    HttpApiEndpoint.get('getTenantAi', '/llm/tenant', {
      success: tenantView,
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('previewTenantNotice', '/llm/tenant/notice', {
      payload: details,
      success: Schema.Struct({ notice, digest }),
      error: [LlmTenantDetailsInvalid, LlmTenantUnavailable, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('enableTenantAi', '/llm/tenant/enable', {
      payload: Schema.Struct({ details, digest, accepted: Schema.Literal(true) }),
      success: tenantView,
      error: [
        LlmTenantDetailsInvalid,
        LlmTenantUnavailable,
        LlmTenantNoticeChanged,
        AccessDenied,
        BadRequest,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('updateTenantAiDetails', '/llm/tenant/details', {
      payload: Schema.Struct({ details, digest, accepted: Schema.Literal(true) }),
      success: tenantView,
      error: [
        LlmTenantDetailsInvalid,
        LlmTenantNotEnabled,
        LlmTenantNoticeChanged,
        AccessDenied,
        BadRequest,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('disableTenantAi', '/llm/tenant/disable', {
      success: tenantView,
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listTenantAiConfirmations', '/llm/tenant/confirmations', {
      query: Schema.Struct(pageQuery),
      success: pageOf(confirmationSummary),
      error: [AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getTenantAiConfirmation', '/llm/tenant/confirmations/:id', {
      params: Schema.Struct({ id: uuidInput }),
      success: Schema.Struct({ confirmation: confirmationSummary, body: Schema.String }),
      error: [LlmTenantConfirmationNotFound, AccessDenied, BadRequest],
    }).middleware(Authenticated),
  )

const code = boundedText(63)
const conditions = Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String }))
const feature = Schema.Struct({
  code,
  name: Schema.String,
  state: Schema.Literals(['off', 'on', 'paused']),
  conditions,
  added: Schema.Array(Schema.String),
  removed: Schema.Array(Schema.String),
  available: Schema.Boolean,
})
const info = Schema.Struct({
  conditions,
  tips: Schema.Array(Schema.Struct({ title: Schema.String, body: Schema.String })),
  advice: Schema.String,
  digest,
  seen: Schema.Boolean,
})
const errors = [
  LlmTenantNoticeChanged,
  LlmTenantUnavailable,
  LlmTenantDetailsInvalid,
  AccessDenied,
  BadRequest,
]
export const featuresApi = HttpApiGroup.make('llmFeatures').add(
  HttpApiEndpoint.get('features', '/llm/features', {
    success: Schema.Array(feature),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('preview', '/llm/features/preview', {
    payload: Schema.Struct({ code, details }),
    success: Schema.Struct({ body: Schema.String, digest }),
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('change', '/llm/features/change', {
    payload: Schema.Union([
      Schema.Struct({ code, action: Schema.Literal('disable') }),
      Schema.Struct({
        code,
        action: Schema.Literal('confirm'),
        details,
        digest,
        accepted: Schema.Literal(true),
      }),
    ]),
    success: feature,
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('notice', '/llm/features/:code/notice', {
    params: Schema.Struct({ code }),
    success: info,
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('start', '/llm/features/start', {
    payload: Schema.Struct({ code, digest }),
    success: info,
    error: errors,
  }).middleware(Authenticated),
)
