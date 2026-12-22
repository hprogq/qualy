import { defineEntity } from '@mikro-orm/core'

// The tables the model gateway owns: one row per call it let through, one row
// per tenant that has said whether it uses models at all, and every notice a
// tenant confirmed on the way.
//
// No foreign keys to tenants. The ledger and the confirmations outlive the
// rows they would point at by design - both have retention minimums of
// their own - so deleting a tenant must not cascade into them.

const p = defineEntity.properties

/**
 * One call to a model, from the moment its cost was reserved.
 *
 * Written before the request leaves, so a call that never comes back still
 * counts against the budget it was allowed under. What it cost is settled
 * afterwards: the provider's own count when it sent one, otherwise the
 * reservation stands as the charge and `usage_known` says so.
 *
 * Metadata only. The prompt, the answer and any attachment never land here;
 * a ledger that held them would be a second copy of whatever the caller sent,
 * kept for as long as the accounting is.
 */
export const LlmCall = defineEntity({
  name: 'LlmCall',
  tableName: 'llm_calls',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    /** what the caller declared the call was for, e.g. `assessment-assist.item-proposal` */
    purpose: p.string().length(63),
    /** the kind of data the caller declared it was sending */
    dataClass: p.string().length(31),
    /** provider and model, as the profile table names them */
    profile: p.string().length(63),
    /** the caller's own unit of work, when it budgets several calls together */
    runRef: p.string().length(127).nullable(),
    status: p.string().length(31).default('reserved'),
    /** what the call was allowed to cost, in millionths of a yuan */
    reservedCostMicros: p.bigint(),
    /** what it is charged at once settled; the reservation when usage never arrived */
    costMicros: p.bigint().nullable(),
    usageKnown: p.boolean().default(false),
    inputTokens: p.integer().nullable(),
    cachedInputTokens: p.integer().nullable(),
    outputTokens: p.integer().nullable(),
    reasoningTokens: p.integer().nullable(),
    /** why it did not succeed, as a code; never provider text */
    errorCode: p.string().length(63).nullable(),
    latencyMs: p.integer().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    settledAt: p.datetime().nullable(),
  },
  checks: [
    {
      name: 'chk_llm_calls_status',
      expression: `status IN ('reserved', 'succeeded', 'invalid_output', 'failed', 'unknown')`,
    },
    {
      name: 'chk_llm_calls_data_class',
      expression: `data_class IN ('synthetic', 'public', 'tenant_content', 'personal')`,
    },
    { name: 'chk_llm_calls_reserved_cost', expression: 'reserved_cost_micros >= 0' },
    {
      name: 'chk_llm_calls_settled',
      expression: `(status = 'reserved') = (settled_at IS NULL) AND (status = 'reserved') = (cost_micros IS NULL)`,
    },
  ],
  indexes: [
    {
      name: 'idx_llm_calls_tenant_created',
      expression: 'create index idx_llm_calls_tenant_created on llm_calls (tenant_id, created_at)',
    },
    {
      name: 'idx_llm_calls_run',
      expression:
        'create index idx_llm_calls_run on llm_calls (tenant_id, run_ref) where run_ref is not null',
    },
    {
      // the retention purge walks settled calls oldest first
      name: 'idx_llm_calls_settled',
      expression: `create index idx_llm_calls_settled on llm_calls (settled_at) where status <> 'reserved'`,
    },
    {
      name: 'idx_llm_calls_reserved',
      expression: `create index idx_llm_calls_reserved on llm_calls (created_at) where status = 'reserved'`,
    },
  ],
})

/**
 * Whether one tenant uses models, and how many times that has changed.
 *
 * No row means never enabled. The generation moves on every change in either
 * direction, so work started under one setting can tell, when it comes back,
 * that the setting it started under is no longer the one in force - even if
 * the tenant switched off and on again while it was away.
 */
export const LlmTenantSwitch = defineEntity({
  name: 'LlmTenantSwitch',
  tableName: 'llm_tenant_switches',
  properties: {
    tenantId: p.uuid().primary(),
    enabled: p.boolean(),
    generation: p.integer().default(0),
    /** which version of the service terms the tenant accepted when it last enabled */
    termsVersion: p.string().length(31).nullable(),
    /**
     * The material conditions the tenant confirmed - recipients, purposes,
     * data classes, regions, operator, environment - as a digest. The gateway
     * sends only while it equals what this deployment would disclose now.
     */
    scopeDigest: p.string().length(64).nullable(),
    /** the confirmation in effect while enabled */
    confirmationId: p.uuid().nullable(),
    changedAt: p.datetime().defaultRaw('now()'),
    changedByUserId: p.uuid().nullable(),
  },
  checks: [
    { name: 'chk_llm_tenant_switches_generation', expression: 'generation >= 0' },
    {
      name: 'chk_llm_tenant_switches_terms',
      expression: 'NOT enabled OR terms_version IS NOT NULL',
    },
  ],
})

/**
 * One notice a tenant confirmed, exactly as it was shown.
 *
 * Append-only: the body, its digest and the disclosure facts behind it are
 * never rewritten, whatever happens later to the tenant's details, the
 * deployment, the provider records or the notice text. The only change a row
 * sees is its end - turned off, or superseded by a later confirmation - set
 * once.
 */
export const LlmTenantConfirmation = defineEntity({
  name: 'LlmTenantConfirmation',
  tableName: 'llm_tenant_confirmations',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    /** enable, reconfirm or update */
    kind: p.string().length(15),
    /** the switch generation this confirmation is in effect under */
    generation: p.integer(),
    termsVersion: p.string().length(31),
    locale: p.string().length(15),
    /** the notice as shown, every section rendered */
    body: p.text(),
    /** sha256 of the body, hex */
    bodyDigest: p.string().length(64),
    scopeDigest: p.string().length(64),
    /** the facts the body was rendered from: institution, contact, operator, recipients, features, retention */
    disclosure: p.json<Record<string, unknown>>(),
    confirmedByUserId: p.uuid(),
    confirmedAt: p.datetime(),
    endedAt: p.datetime().nullable(),
    /** disabled or superseded */
    endReason: p.string().length(15).nullable(),
  },
  checks: [
    {
      name: 'chk_llm_tenant_confirmations_kind',
      expression: `kind IN ('enable', 'reconfirm', 'update')`,
    },
    {
      name: 'chk_llm_tenant_confirmations_end',
      expression: `(ended_at IS NULL) = (end_reason IS NULL) AND (end_reason IS NULL OR end_reason IN ('disabled', 'superseded'))`,
    },
  ],
  indexes: [
    {
      name: 'idx_llm_tenant_confirmations_tenant_confirmed',
      expression:
        'create index idx_llm_tenant_confirmations_tenant_confirmed on llm_tenant_confirmations (tenant_id, confirmed_at desc, id desc)',
    },
    {
      // at most one confirmation in effect per tenant
      name: 'uq_llm_tenant_confirmations_open',
      expression:
        'create unique index uq_llm_tenant_confirmations_open on llm_tenant_confirmations (tenant_id) where ended_at is null',
    },
  ],
})

const scope = () => ({ tenantId: p.uuid().primary(), feature: p.string().length(63).primary() })
const accepted = () => p.json<unknown[]>()
export const LlmFeature = defineEntity({
  name: 'LlmFeature',
  tableName: 'llm_features',
  properties: {
    ...scope(),
    enabled: p.boolean(),
    conditions: accepted(),
    confirmationId: p.uuid().nullable(),
    details: p.json<Record<string, string>>().nullable(),
    changedAt: p.datetime(),
    changedBy: p.uuid(),
  },
})
export const LlmUserNotice = defineEntity({
  name: 'LlmUserNotice',
  tableName: 'llm_user_notices',
  properties: {
    ...scope(),
    userId: p.uuid().primary(),
    conditions: accepted(),
    seenAt: p.datetime(),
  },
})
export const LlmFeatureConfirmation = defineEntity({
  name: 'LlmFeatureConfirmation',
  tableName: 'llm_feature_confirmations',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    feature: p.string().length(63),
    kind: p.string(),
    locale: p.string(),
    body: p.text(),
    bodyDigest: p.string().length(64),
    disclosure: p.json<Record<string, unknown>>(),
    conditions: accepted(),
    confirmedBy: p.uuid(),
    confirmedAt: p.datetime(),
    endedAt: p.datetime().nullable(),
    endReason: p.string().nullable(),
  },
})
// Independent of the legacy confirmation history. Existing rows are never
// ended or rewritten; each subsequent change identifies its source snapshot.
export const LlmChange = defineEntity({
  name: 'LlmChange',
  tableName: 'llm_changes',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    operationId: p.uuid(),
    sequence: p.integer(),
    kind: p.string(),
    actorId: p.uuid(),
    occurredAt: p.datetime(),
    capabilities: p.json<unknown[]>(),
    fields: p.json<unknown[]>(),
    snapshot: p.json<Record<string, unknown>>().nullable(),
    references: p.json<Record<string, string>>(),
  },
  indexes: [
    {
      name: 'idx_llm_changes_history',
      expression:
        'create unique index idx_llm_changes_history on llm_changes (tenant_id,occurred_at desc,operation_id desc,sequence)',
    },
  ],
})
export const entities = [
  LlmChange,
  LlmFeature,
  LlmFeatureConfirmation,
  LlmUserNotice,
  LlmCall,
  LlmTenantSwitch,
  LlmTenantConfirmation,
] as const
