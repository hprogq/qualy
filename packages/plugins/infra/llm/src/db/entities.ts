import { defineEntity } from '@mikro-orm/core'

// The two tables the model gateway owns: one row per call it let through, and
// one row per tenant that has said whether it uses models at all.
//
// No foreign keys to tenants. The gateway is infrastructure under the business
// plugins; it carries a tenant id it was handed and knows nothing else about
// what a tenant is, the way storage does.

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

export const entities = [LlmCall, LlmTenantSwitch] as const
