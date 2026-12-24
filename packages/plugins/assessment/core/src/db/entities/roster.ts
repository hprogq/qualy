import { defineEntity } from '@mikro-orm/core'
import { p, tenantOf } from './columns.ts'

// What somebody once imported, and on what grounds.
//
// A record of an act, not a definition: "on 12 August these units and these
// user types were used to add 128 people". It is history, and nothing reads
// it to decide anything - who takes part in a batch is the roster and only
// the roster. A batch that kept a live "participant scope" would be two
// answers to one question, and every organizational change would ask which
// of them wins.
export const RosterImport = defineEntity({
  name: 'RosterImport',
  tableName: 'roster_imports',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('roster_imports_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    // the query that was run, as it was written: ids rather than references,
    // because a unit deleted afterwards must not erase the record of it
    orgNodeIds: p.json<readonly string[]>(),
    userTypeIds: p.json<readonly string[]>(),
    importedCount: p.integer(),
    actorId: p.uuid().nullable(),
    occurredAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      name: 'idx_roster_imports_batch',
      expression:
        'create index idx_roster_imports_batch on roster_imports (tenant_id, batch_id, occurred_at desc)',
    },
  ],
})

/**
 * What happened to somebody's place in a round, in the order it happened.
 *
 * The participant row is the truth about who is in the round now; this is
 * the truth about how they came to be. Without it, taking somebody off the
 * list and putting them back left no trace of either: the row's own columns
 * are the current state, and restoring one clears the withdrawal it replaced.
 * Append-only, and nothing reads it to make a decision.
 */
export const BatchParticipantEvent = defineEntity({
  name: 'BatchParticipantEvent',
  tableName: 'batch_participant_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_participant_events_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    participantId: p.uuid(),
    /** included, excluded, readmitted, placement-synced, placement-kept */
    kind: p.string().length(31),
    actorId: p.uuid().nullable(),
    reason: p.string().length(500).nullable(),
    // what a placement decision was made about: where the round had the
    // person, where the organization had them, and what the round took
    details: p.json<Record<string, unknown>>().defaultRaw(`'{}'::jsonb`),
    occurredAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_batch_participant_events_kind',
      expression: `kind IN ('included', 'excluded', 'readmitted', 'placement-synced', 'placement-kept')`,
    },
  ],
  indexes: [
    {
      name: 'idx_batch_participant_events_participant',
      expression:
        'create index idx_batch_participant_events_participant on batch_participant_events (tenant_id, participant_id, occurred_at desc)',
    },
  ],
})

// The frozen roster. anchor_path freezes the id chain, anchor_lineage freezes
// each level's node type alongside it - RoleAt resolves against the frozen
// node, then reads current holders, so org restructures and type changes
// never rewrite who reviews whom (ADR 0006). Never auto-added or auto-removed;
// excluded keeps every row.
export const BatchParticipant = defineEntity({
  name: 'BatchParticipant',
  tableName: 'batch_participants',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_participants_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    userId: p.uuid(),
    assessmentAnchorNodeId: p.uuid(),
    anchorPath: p.string().type('ltree'),
    // [{nodeId, nodeTypeId}] from the anchor up to the root, frozen at
    // inclusion; jsonb on purpose - a snapshot chained back to live rows by
    // foreign keys would stop being one
    anchorLineage: p.json<readonly Record<string, unknown>[]>(),
    userTypeId: p.uuid(),
    // The fingerprint of the organization's placement somebody last decided
    // about: synced to it or kept the round's. The frozen columns only move
    // on such a decision (or a readmission); this is what stops a change that
    // was looked at and kept from being raised again. Null until the first
    // decision, when the frozen columns themselves are what was last settled.
    reconciledOrgStateHash: p.string().length(64).nullable(),
    status: p.string().length(16).defaultRaw(`'active'`),
    includedAt: p.datetime().defaultRaw('now()'),
    includedBy: p.uuid().nullable(),
    excludedAt: p.datetime().nullable(),
    excludedBy: p.uuid().nullable(),
    // why somebody was taken out, for the round where they had already
    // submitted something: membership is withdrawn, never deleted
    exclusionReason: p.string().length(500).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_batch_participants_status',
      expression: `status IN ('active', 'excluded')`,
    },
  ],
  indexes: [
    {
      name: 'uq_batch_participants_tenant_id_id',
      expression:
        'create unique index uq_batch_participants_tenant_id_id on batch_participants (tenant_id, id)',
    },
    {
      name: 'uq_batch_participants_tenant_batch_user',
      expression:
        'create unique index uq_batch_participants_tenant_batch_user on batch_participants (tenant_id, batch_id, user_id)',
    },
    // the target of the entries same-batch reference: an entry names its
    // participant together with its batch, and this is what makes that pair
    // checkable
    {
      name: 'uq_batch_participants_tenant_batch_id',
      expression:
        'create unique index uq_batch_participants_tenant_batch_id on batch_participants (tenant_id, batch_id, id)',
    },
    // referencing sides of the user, anchor and type foreign keys
    {
      name: 'idx_batch_participants_tenant_user',
      expression:
        'create index idx_batch_participants_tenant_user on batch_participants (tenant_id, user_id)',
    },
    {
      name: 'idx_batch_participants_tenant_anchor',
      expression:
        'create index idx_batch_participants_tenant_anchor on batch_participants (tenant_id, assessment_anchor_node_id)',
    },
    {
      name: 'idx_batch_participants_tenant_user_type',
      expression:
        'create index idx_batch_participants_tenant_user_type on batch_participants (tenant_id, user_type_id)',
    },
    // subtree jurisdiction and roster-diff queries over the frozen path
    {
      name: 'idx_batch_participants_anchor_path_gist',
      expression:
        'create index idx_batch_participants_anchor_path_gist on batch_participants using gist (anchor_path)',
    },
  ],
})
