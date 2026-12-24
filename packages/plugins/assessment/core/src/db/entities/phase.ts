import { defineEntity } from '@mikro-orm/core'
import { CODE, p, tenantKeyOf, tenantOf } from './columns.ts'

// One named business phase in a batch's timeline queue. No start/end columns:
// an interval is [this phase's actual_entry_at, the next one's), derived and
// therefore unable to express gaps or overlaps.
export const BatchPhase = defineEntity({
  name: 'BatchPhase',
  tableName: 'batch_phases',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_phases_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    ordinal: p.integer(),
    phaseKey: p.string().length(63),
    displayName: p.string().length(100),
    // prose about the phase, shown wherever the phase is: what it is for, or
    // why it has no time yet. Drives nothing (32.41)
    description: p.string().length(500).default(''),
    // the instant it is due to begin, or null while it is unscheduled. There
    // is no second way to enter a phase: a time or an administrator
    plannedEntryAt: p.datetime().nullable(),
    // what the round is waiting for before this phase can be given a time
    // ("waiting on the college's approval"). Read only while there is no
    // time: once one is set, the sentence is about a decision already made
    entryNote: p.string().length(200).default(''),
    // the semantic instant the phase began: a scheduled boundary records its
    // planned value however late the scheduler ran (the machine's execution
    // instant goes to phase_events.processed_at); immutable once set
    actualEntryAt: p.datetime().nullable(),
    // permission codes this phase opens, checked against PHASE_GATED
    permissionProfile: p.json<readonly string[]>().defaultRaw(`'[]'`),
    // provenance of a template application; survives template deletion
    sourceTemplateId: p.uuid().nullable(),
    sourceTemplateVersion: p.integer().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_batch_phases_ordinal_non_negative', expression: 'ordinal >= 0' },
    { name: 'chk_batch_phases_phase_key_format', expression: `phase_key ~ ${CODE}` },
    { name: 'chk_batch_phases_display_name_not_blank', expression: `btrim(display_name) <> ''` },
  ],
  indexes: [
    {
      name: 'uq_batch_phases_tenant_id_id',
      expression:
        'create unique index uq_batch_phases_tenant_id_id on batch_phases (tenant_id, id)',
    },
    {
      name: 'uq_batch_phases_tenant_batch_ordinal',
      expression:
        'create unique index uq_batch_phases_tenant_batch_ordinal on batch_phases (tenant_id, batch_id, ordinal)',
    },
    {
      // the target of the batch's same-batch current-phase reference
      name: 'uq_batch_phases_tenant_batch_id',
      expression:
        'create unique index uq_batch_phases_tenant_batch_id on batch_phases (tenant_id, batch_id, id)',
    },
  ],
})

// append-only audit of plan edits and actual transitions; actor is recorded
// as a historical fact, deliberately without a foreign key, so the audit
// outlives any account
export const PhaseEvent = defineEntity({
  name: 'PhaseEvent',
  tableName: 'phase_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('phase_events_tenant_id_tenants_id_fkey'),
    phaseId: p.uuid(),
    kind: p.string().length(31),
    plannedAt: p.datetime().nullable(),
    // the semantic instant a transition took effect
    actualAt: p.datetime().nullable(),
    // when the machine executed it, for scheduled boundaries processed late
    processedAt: p.datetime().nullable(),
    actorId: p.uuid().nullable(),
    reason: p.text().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [{ name: 'chk_phase_events_kind_format', expression: `kind ~ ${CODE}` }],
  indexes: [
    {
      name: 'idx_phase_events_tenant_phase_created',
      expression:
        'create index idx_phase_events_tenant_phase_created on phase_events (tenant_id, phase_id, created_at)',
    },
  ],
})

// Tenant-level presets, in two kinds that share a table but not a meaning:
// a 'timeline' is a whole phase sequence a draft batch can start from, while
// a 'phase' describes one phase's options (name and what it opens) and is
// applied to a single row of a plan. Application copies, never inherits.
export const PhaseTemplate = defineEntity({
  name: 'PhaseTemplate',
  tableName: 'phase_templates',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('phase_templates_tenant_id_tenants_id_fkey'),
    name: p.string().length(100),
    kind: p.string().length(16).default('timeline'),
    version: p.integer().default(1),
    phases: p.json<readonly Record<string, unknown>[]>().defaultRaw(`'[]'`),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_phase_templates_name_not_blank', expression: `btrim(name) <> ''` },
    { name: 'chk_phase_templates_kind', expression: `kind IN ('timeline', 'phase')` },
    { name: 'chk_phase_templates_version_positive', expression: 'version >= 1' },
  ],
  indexes: [
    {
      name: 'uq_phase_templates_tenant_name',
      expression:
        'create unique index uq_phase_templates_tenant_name on phase_templates (tenant_id, name)',
    },
  ],
})

// a scoped supplementary phase's item allowance; empty means unrestricted.
// item_id carries a real key to assessment_items (cascade: only a draft
// item with no business facts can be hard-deleted, and a phase allowance
// naming it should go with it). Since empty reads as unrestricted, the
// cascade may narrow an allowance but never empty one: deleting the last
// item a phase names is refused in the item service before it gets here.
// Same-batch membership is the service's check, like the participant
// allowance.
export const PhaseItemScope = defineEntity({
  name: 'PhaseItemScope',
  tableName: 'phase_item_scopes',
  properties: {
    tenantId: tenantKeyOf('phase_item_scopes_tenant_id_tenants_id_fkey'),
    phaseId: p.uuid().primary(),
    itemId: p.uuid().primary(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
})

// a scoped supplementary phase's participant allowance; empty means unrestricted
export const PhaseParticipantScope = defineEntity({
  name: 'PhaseParticipantScope',
  tableName: 'phase_participant_scopes',
  properties: {
    tenantId: tenantKeyOf('phase_participant_scopes_tenant_id_tenants_id_fkey'),
    phaseId: p.uuid().primary(),
    participantId: p.uuid().primary(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      name: 'idx_phase_participant_scopes_tenant_participant',
      expression:
        'create index idx_phase_participant_scopes_tenant_participant on phase_participant_scopes (tenant_id, participant_id)',
    },
  ],
})
