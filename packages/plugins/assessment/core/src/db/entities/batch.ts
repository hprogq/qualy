import { defineEntity } from '@mikro-orm/core'
import { p, tenantKeyOf, tenantOf } from './columns.ts'

// One batch = one round of assessment. Who takes part in it is the roster and
// nothing else: the organizational units somebody once imported from are a
// record of that act (roster_imports), not a standing definition the roster
// has to be kept in step with.
export const AssessmentBatch = defineEntity({
  name: 'AssessmentBatch',
  tableName: 'assessment_batches',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_batches_tenant_id_tenants_id_fkey'),
    name: p.string().length(255),
    // administrator-authored markdown; business data, not a message catalog key
    descriptionMd: p.text().nullable(),
    // material dates are half-open [start, end): certificates carry dates, not
    // instants, so a date range avoids 23:59:59.999 and timezone noise
    materialRange: p.string().type('daterange'),
    // process times are timestamptz displayed in this zone
    timezone: p.string().length(63).defaultRaw(`'Asia/Shanghai'`),
    status: p.string().length(16).defaultRaw(`'draft'`),
    // monotonic counter behind the append-only config event log; a ScoreRun
    // freezes the value it read, which is what makes stale runs detectable
    configRevision: p.integer().default(0),
    // the score tree is written as a whole set, so a save states the version
    // it was composed against and every accepted one moves it on: without it
    // the later of two concurrent full-tree payloads deletes what the earlier
    // added, because omission is how the set says "removed"
    scoreGroupsVersion: p.integer().default(1),
    // the low-risk sugar switch (§9): a participant who has not submitted
    // anything yet may have an anchor change synced without the diff panel.
    // A config slot only until entries exist to define "first submission".
    // projection of the phase queue, never authoritative
    currentPhaseId: p.uuid().nullable(),
    // the labels a reviewer picks a reason from, one list per act:
    // {reject: string[], escalate: string[]}. Configuration, not history -
    // the chosen label is copied onto the review event, so editing these
    // lists never rewrites what anybody already said
    reviewReasons: p.json<Record<string, unknown>>().defaultRaw(`'{}'`),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_assessment_batches_name_not_blank', expression: `btrim(name) <> ''` },
    {
      name: 'chk_assessment_batches_status',
      expression: `status IN ('draft', 'active', 'archived')`,
    },
    { name: 'chk_assessment_batches_timezone_not_blank', expression: `btrim(timezone) <> ''` },
    {
      name: 'chk_assessment_batches_config_revision_non_negative',
      expression: 'config_revision >= 0',
    },
  ],
  indexes: [
    // (tenant_id, id) backs the tenant-scoped composite foreign keys, here and
    // in every table below: the database itself rejects cross-tenant references
    {
      name: 'uq_assessment_batches_tenant_id_id',
      expression:
        'create unique index uq_assessment_batches_tenant_id_id on assessment_batches (tenant_id, id)',
    },
    {
      name: 'idx_assessment_batches_tenant_status',
      expression:
        'create index idx_assessment_batches_tenant_status on assessment_batches (tenant_id, status)',
    },
  ],
})

// The units a batch faces - its population's definition, as a set. Rows
// reference living org units by id and nothing else: the unit's current
// position resolves at read time, so a class moved elsewhere in the tree
// stays in scope. Deliberately no foreign key to org_nodes - a deleted unit
// must surface as a scope-integrity warning on the diff panel rather than
// vanish with its row or block the deletion; the service validates tenant
// and existence at write.
// What somebody once imported, and on what grounds.
//
// A record of an act, not a definition: "on 12 August these units and these
// user types were used to add 128 people". It is history, and nothing reads
// it to decide anything - who takes part in a batch is the roster and only
// the roster. A batch that kept a live "participant scope" would be two
// answers to one question, and every organizational change would ask which
// of them wins.
/**
 * Where a round is administered from, frozen when it is created.
 *
 * The roster answers who takes part; it cannot also answer who may run the
 * round, because a round with nobody in it would then be nobody's - and
 * "nobody's" resolved to "anybody holding the permission somewhere", which
 * let an administrator of one college pick up an empty draft belonging to
 * another and fill it with their own people. These are the units the round
 * was drawn from, and they stay whatever happens to the roster.
 */
export const BatchManagementAnchor = defineEntity({
  name: 'BatchManagementAnchor',
  tableName: 'batch_management_anchors',
  properties: {
    tenantId: tenantKeyOf('batch_management_anchors_tenant_id_tenants_id_fkey'),
    batchId: p.uuid().primary(),
    orgNodeId: p.uuid().primary(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
})

// What happened to the batch as a whole, as facts rather than as a column
// that can be nulled out.
//
// Archiving and reopening are not a flag flipping back and forth: a batch was
// closed on the 20th and opened again on the 3rd, and the fortnight in
// between is a real interval that the last phase did not run through. Kept
// append-only for the same reason phase_events is, and without a foreign key
// to the actor, so the record outlives the account.
export const BatchLifecycleEvent = defineEntity({
  name: 'BatchLifecycleEvent',
  tableName: 'batch_lifecycle_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_lifecycle_events_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    kind: p.string().length(31),
    occurredAt: p.datetime().defaultRaw('now()'),
    actorId: p.uuid().nullable(),
    reason: p.text().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_batch_lifecycle_events_kind',
      expression: `kind IN ('archived', 'reopened')`,
    },
    // reopening a finished batch is the one act nobody may perform silently
    {
      name: 'chk_batch_lifecycle_events_reopen_reason',
      expression: `kind <> 'reopened' OR btrim(coalesce(reason, '')) <> ''`,
    },
  ],
  indexes: [
    {
      name: 'idx_batch_lifecycle_events_tenant_batch_occurred',
      expression:
        'create index idx_batch_lifecycle_events_tenant_batch_occurred on batch_lifecycle_events (tenant_id, batch_id, occurred_at)',
    },
  ],
})

// append-only config event log behind assessment_batches.config_revision;
// actor recorded without a foreign key for the same reason as phase_events
export const BatchConfigRevision = defineEntity({
  name: 'BatchConfigRevision',
  tableName: 'batch_config_revisions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_config_revisions_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    revision: p.integer(),
    actorId: p.uuid().nullable(),
    diff: p.json<Record<string, unknown>>(),
    reason: p.text().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [{ name: 'chk_batch_config_revisions_revision_positive', expression: 'revision >= 1' }],
  indexes: [
    {
      name: 'uq_batch_config_revisions_tenant_batch_revision',
      expression:
        'create unique index uq_batch_config_revisions_tenant_batch_revision on batch_config_revisions (tenant_id, batch_id, revision)',
    },
  ],
})
