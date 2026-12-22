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
  tips: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      body: Schema.String,
      /** the words in the body that open the deployment's description */
      link: Schema.NullOr(Schema.String),
    }),
  ),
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
export const ChangeKind = Schema.Literals([
  'enable',
  'disable',
  'open',
  'close',
  'details',
  'reconfirm',
])
const names = Schema.Array(Schema.String)
const providerInfo = Schema.Struct({
  provider: Schema.String,
  name: Schema.String,
  company: Schema.String,
  region: Schema.String,
  recipientId: Schema.String,
  regionId: Schema.String,
  access: Schema.String,
  storage: Schema.String,
  service: Schema.String,
  training: Schema.String,
  cache: Schema.String,
  retention: Schema.String,
  deletion: Schema.String,
  sources: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      url: Schema.String,
      effective: Schema.NullOr(Schema.String),
    }),
  ),
  recordVersion: Schema.NullOr(Schema.String),
  reviewedAt: Schema.NullOr(Schema.String),
  models: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      kind: Schema.Literals(['chat', 'embedding', 'rerank']),
      label: Schema.String,
    }),
  ),
  capabilities: names,
})
export const ListedCapability = Schema.Struct({
  code,
  name: Schema.String,
  purpose: Schema.String,
  data: names,
})
const state = Schema.Struct({
  ...feature.fields,
  ...ListedCapability.fields,
  enabled: Schema.Boolean,
  lastConfirmedAt: Schema.NullOr(Schema.String),
  /** the change record that keeps the terms last confirmed, as they were shown */
  confirmedBy: Schema.NullOr(uuidInput),
  unchanged: Schema.Boolean,
  previous: conditions,
})
const settings = Schema.Struct({
  service: state,
  details: Schema.NullOr(details),
  version: Schema.String,
  providers: Schema.Array(providerInfo),
  capabilities: Schema.Array(state),
  needsAttention: Schema.Boolean,
})
const operation = {
  kind: ChangeKind,
  capabilities: Schema.optional(Schema.Array(code)),
  details: Schema.optional(details),
}
const previewResult = Schema.Struct({
  body: Schema.String,
  digest,
  requiresConfirmation: Schema.Boolean,
  changed: Schema.Boolean,
})
export const FieldChange = Schema.Struct({
  field: Schema.Literals(['legalName', 'department', 'contact']),
  before: Schema.NullOr(Schema.String),
  after: Schema.NullOr(Schema.String),
})
const row = Schema.Struct({
  id: uuidInput,
  actor: Schema.Struct({ id: uuidInput, displayName: Schema.String }),
  occurredAt: Schema.String,
  operationId: uuidInput,
  sequence: Schema.Int,
  kind: ChangeKind,
  version: Schema.NullOr(Schema.String),
  capabilities: Schema.Array(Schema.Struct({ code, name: Schema.String })),
  count: Schema.Int,
  fields: names,
  hasDetails: Schema.Boolean,
  hasSnapshot: Schema.Boolean,
})
const record = Schema.Struct({
  ...row.fields,
  capabilities: Schema.Array(ListedCapability),
  changes: Schema.Array(FieldChange),
  details: Schema.NullOr(details),
  references: Schema.Record(Schema.String, Schema.String),
})
/** what the settings screen reads, for the parts of it that draw one piece each */
export type SettingsView = typeof settings.Type
export type CapabilityState = typeof state.Type
export type ProviderView = typeof providerInfo.Type
export type InstitutionDetails = typeof details.Type
export type ChangeRow = typeof row.Type
export type SettingsChange = {
  readonly kind: typeof ChangeKind.Type
  readonly capabilities?: readonly string[]
  readonly details?: InstitutionDetails
}
const params = Schema.Struct({ id: uuidInput })
const readErrors = [LlmTenantConfirmationNotFound, AccessDenied, BadRequest]
export const featuresApi = HttpApiGroup.make('llmFeatures').add(
  HttpApiEndpoint.get('settings', '/llm/settings', { success: settings, error: errors }).middleware(
    Authenticated,
  ),
  HttpApiEndpoint.get('attention', '/llm/settings/attention', {
    success: Schema.Struct({ needsAttention: Schema.Boolean }),
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('previewSettings', '/llm/settings/preview', {
    payload: Schema.Struct(operation),
    success: previewResult,
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('changeSettings', '/llm/settings/change', {
    payload: Schema.Struct({
      ...operation,
      digest: Schema.optional(digest),
      accepted: Schema.optional(Schema.Literal(true)),
    }),
    success: previewResult,
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('changes', '/llm/settings/changes', {
    query: Schema.Struct(pageQuery),
    success: pageOf(row),
    error: [AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('changeDetail', '/llm/settings/changes/:id', {
    params,
    success: record,
    error: readErrors,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('snapshot', '/llm/settings/changes/:id/snapshot', {
    params,
    success: Schema.Array(
      Schema.Struct({
        id: uuidInput,
        locale: Schema.String,
        body: Schema.String,
        digest,
        version: Schema.NullOr(Schema.String),
      }),
    ),
    error: readErrors,
  }).middleware(Authenticated),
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
  HttpApiEndpoint.get('deployment', '/llm/features/:code/deployment', {
    params: Schema.Struct({ code }),
    success: Schema.Struct({ title: Schema.String, body: Schema.String }),
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('start', '/llm/features/start', {
    payload: Schema.Struct({ code, digest }),
    success: info,
    error: errors,
  }).middleware(Authenticated),
)
