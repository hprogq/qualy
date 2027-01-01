import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { BadRequest, boundedText, pageOf, pageQuery, uuidInput } from '@qualy/api-kit/schema'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import {
  LlmTenantConfirmationNotFound,
  LlmTenantDetailsInvalid,
  LlmTenantNoticeChanged,
  LlmTenantUnavailable,
  LlmPersonNotFound,
} from './tenant-errors.ts'

const details = Schema.Struct({
  legalName: boundedText(200),
  department: boundedText(200),
  contact: boundedText(200),
})

const digest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

const code = boundedText(63)
const conditions = Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String }))
const feature = Schema.Struct({
  code,
  name: Schema.String,
  state: Schema.Literals(['off', 'on', 'paused']),
  conditions,
  added: Schema.Array(Schema.String),
  removed: Schema.Array(Schema.String),
  /** the day what is to be confirmed takes effect, in words, where it is still to come */
  takesEffect: Schema.NullOr(Schema.String),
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
  // who may use it: everybody here, or whoever a role gives it to
  'everyone',
  'roles',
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
  operations: Schema.Array(Schema.Struct({ label: Schema.String, always: Schema.Boolean })),
  /** present on one that runs with nobody asking, and what has to hold each time */
  unattended: Schema.optional(Schema.Struct({ basis: Schema.NullOr(Schema.String) })),
})
/** something the terms name, under the key a change of the terms names it by */
const named = { key: Schema.String, label: Schema.String }
const actor = Schema.Struct({ id: uuidInput, displayName: Schema.String })
const state = Schema.Struct({
  ...feature.fields,
  purpose: Schema.String,
  /** a drawing of the shared icon set, by its name */
  icon: Schema.NullOr(Schema.String),
  data: Schema.Array(
    Schema.Struct({
      ...named,
      /** about people who can be told by it */
      personal: Schema.Boolean,
    }),
  ),
  operations: Schema.Array(
    Schema.Struct({
      ...named,
      /** as what was done is counted under */
      id: Schema.String,
      /** a person decides on it every time, and cannot let it go on by itself */
      always: Schema.Boolean,
      reach: Schema.Literals(['own', 'shared']),
      /** how it is taken back; null where it cannot be */
      undo: Schema.NullOr(Schema.String),
    }),
  ),
  /** present on one that runs with nobody asking, and what has to hold each time */
  unattended: ListedCapability.fields.unattended,
  enabled: Schema.Boolean,
  /** the last time its terms were confirmed, and the record that keeps them as they were shown */
  confirmed: Schema.NullOr(
    Schema.Struct({
      at: Schema.String,
      by: actor,
      change: uuidInput,
      version: Schema.NullOr(Schema.String),
    }),
  ),
  unchanged: Schema.Boolean,
  previous: conditions,
})
const settings = Schema.Struct({
  service: state,
  details: Schema.NullOr(details),
  /** everybody here may use it, whatever roles they have */
  everyone: Schema.Boolean,
  /** who runs this deployment; null where it does not say */
  operator: Schema.NullOr(Schema.Struct({ name: Schema.String, contact: Schema.String })),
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
  actor,
  occurredAt: Schema.String,
  kind: ChangeKind,
  version: Schema.NullOr(Schema.String),
  capabilities: Schema.Array(Schema.Struct({ code, name: Schema.String })),
  changes: Schema.Array(FieldChange),
  /** the terms that were confirmed with it can be read */
  hasTerms: Schema.Boolean,
})
/** what may be spent within so many days, as a share and never as an amount */
const share = Schema.Struct({
  days: Schema.Int,
  /** of a hundred */
  used: Schema.Int,
  /** nothing more goes out for now */
  spent: Schema.Boolean,
  /** when some of it is free again, while all of it is used */
  backOn: Schema.NullOr(Schema.String),
})
export type ShareView = typeof share.Type
/** the same of one person, and why no limit of their own holds them, where none does */
const personal = Schema.Struct({
  ...share.fields,
  unlimited: Schema.NullOr(Schema.Literals(['manager', 'granted'])),
})
export type PersonalView = typeof personal.Type
const exempted = Schema.Struct({
  id: uuidInput,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  since: Schema.String,
  by: Schema.String,
})
export type ExemptedRow = typeof exempted.Type
const use = Schema.Struct({
  /** when each of the days began, on the calendar that was asked for; the last is today */
  starts: Schema.Array(Schema.Int),
  /** how often somebody asked for something on each of them, and how many people there were */
  days: Schema.Array(Schema.Int),
  people: Schema.Int,
  capabilities: Schema.Array(
    Schema.Struct({
      code,
      days: Schema.Array(Schema.Int),
      /** nobody asks for one that runs by itself */
      people: Schema.NullOr(Schema.Int),
      operations: Schema.Array(Schema.Struct({ id: Schema.String, count: Schema.Int })),
    }),
  ),
  budget: share,
})
/** who a capability is open to, by the roles that let them use it */
const reach = Schema.Struct({
  code,
  /** and to everybody else as well, whatever roles they have */
  everyone: Schema.Boolean,
  people: Schema.Int,
  roles: Schema.Array(Schema.Struct({ id: uuidInput, name: Schema.String, people: Schema.Int })),
})
/** what the settings screen reads, for the parts of it that draw one piece each */
export type SettingsView = typeof settings.Type
export type CapabilityState = typeof state.Type
export type ProviderView = typeof providerInfo.Type
export type UseView = typeof use.Type
export type ReachView = typeof reach.Type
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
  // the agreement as it stands now, for whoever is to confirm it or has
  HttpApiEndpoint.get('agreement', '/llm/settings/agreement', {
    success: Schema.Struct({ body: Schema.String, version: Schema.String }),
    error: [LlmTenantUnavailable, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('use', '/llm/settings/use', {
    query: Schema.Struct({ zone: boundedText(64) }),
    success: use,
    error: [LlmTenantUnavailable, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('reach', '/llm/settings/reach', {
    success: Schema.Array(reach),
    error: [AccessDenied, BadRequest],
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
  // what the reader has used themselves; null where there is nothing for them to use
  HttpApiEndpoint.get('ownAllowance', '/llm/allowance', {
    success: Schema.Struct({ allowance: Schema.NullOr(personal) }),
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('personAllowance', '/llm/allowances/:userId', {
    params: Schema.Struct({ userId: uuidInput }),
    success: Schema.Struct({ allowance: Schema.NullOr(personal) }),
    error: [LlmPersonNotFound, ...errors],
  }).middleware(Authenticated),
  // from now on, as if they had used nothing: what the institution used stands
  HttpApiEndpoint.post('resetAllowance', '/llm/allowances/:userId/resets', {
    params: Schema.Struct({ userId: uuidInput }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [LlmPersonNotFound, ...errors],
  }).middleware(Authenticated),
  // whether a limit of their own holds them, besides the institution's
  HttpApiEndpoint.put('limitAllowance', '/llm/allowances/:userId/limit', {
    params: Schema.Struct({ userId: uuidInput }),
    payload: Schema.Struct({ limited: Schema.Boolean }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [LlmPersonNotFound, ...errors],
  }).middleware(Authenticated),
  // the ones an administrator let go past it, the latest first
  HttpApiEndpoint.get('exempted', '/llm/settings/exempted', {
    query: Schema.Struct(pageQuery),
    success: pageOf(exempted),
    error: [AccessDenied, BadRequest],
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
