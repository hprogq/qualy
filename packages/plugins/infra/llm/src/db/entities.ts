import { defineEntity } from '@mikro-orm/core'

// The tables the model gateway owns: one row per call it let through, what
// each institution opened under which terms, every change to that and what
// was shown for it, and which terms each person has seen.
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
    /** who asked for it, where somebody did: a call nobody waits for is nobody's */
    userId: p.uuid().nullable(),
    /** what the caller declared the call was for, e.g. `meetings.minutes` */
    purpose: p.string().length(63),
    /** which of its steps, where it has any */
    step: p.string().length(31).nullable(),
    /** the kind of data the caller declared it was sending */
    dataClass: p.string().length(31),
    /** provider and model, as the profile table names them */
    profile: p.string().length(63),
    /** the caller's own unit of work, when it budgets several calls together */
    runRef: p.string().length(127).nullable(),
    status: p.string().length(31).default('reserved'),
    /** what the call was allowed to cost at list price, in millionths of a yuan */
    reservedCostMicros: p.bigint(),
    /** what it came to once settled; the reservation when usage never arrived */
    costMicros: p.bigint().nullable(),
    /** and what either counts for against a limit, in millionths of a credit */
    reservedCreditMicros: p.bigint().default('0'),
    creditMicros: p.bigint().nullable(),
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
    /** of the service: everybody here may use it, whatever roles they have */
    openToAll: p.boolean().default(false),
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
/**
 * From when on what somebody spent counts against their own limit, where an
 * administrator let it begin anew. The calls stay on record as they are, and
 * count for the institution as before.
 */
export const LlmPersonReset = defineEntity({
  name: 'LlmPersonReset',
  tableName: 'llm_person_resets',
  properties: {
    tenantId: p.uuid().primary(),
    userId: p.uuid().primary(),
    resetAt: p.datetime(),
  },
})
/** somebody whom no limit of their own holds, only what the institution may spend */
export const LlmPersonExemption = defineEntity({
  name: 'LlmPersonExemption',
  tableName: 'llm_person_exemptions',
  properties: {
    tenantId: p.uuid().primary(),
    userId: p.uuid().primary(),
    grantedAt: p.datetime(),
    grantedBy: p.uuid(),
  },
})
// One change to what is open and under which terms. A row is never rewritten:
// it holds what was shown for it, or names the rows it goes on resting on.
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
  LlmUserNotice,
  LlmPersonReset,
  LlmPersonExemption,
  LlmCall,
] as const
