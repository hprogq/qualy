import { defineEntity } from '@mikro-orm/core'
import { p, tenantOf } from './columns.ts'

// What a batch is *about*: the questions it asks (here), the answers people
// give (entry.ts), and the judgment passed on each answer (review.ts). Three
// shared rules govern all of it:
//
//   - History is append-only. Item configuration and entry content are both
//     revision tables; nothing updates a payload in place, and everything
//     that judges or scores an answer anchors the exact revision it judged.
//   - The batch is a boundary the database itself holds. Every reference
//     between two batch-scoped rows carries (tenant_id, batch_id) so that an
//     entry cannot cite an item from another round, whatever a service bug
//     asks for.
//   - Resolution snapshots are values, not references. Who reviews an entry
//     was decided from frozen lineage at submit time; the columns recording
//     that decision (node id, role ids, path) deliberately have no foreign
//     keys, because history must not pin the living org tree.

/**
 * A node of the score tree - only one level of it for now, but the shape is
 * final so nesting is an API change, not a migration.
 *
 * cap and floor are the whole reason the tree exists (ADR-5): combination
 * limits live here and only here, never inside a calculator.
 */
export const ScoreGroup = defineEntity({
  name: 'ScoreGroup',
  tableName: 'score_groups',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('score_groups_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    // the API refuses a parent while grouping is flat; the schema does not,
    // because freezing "flat" into the database would make nesting a
    // destructive change
    parentGroupId: p.uuid().nullable(),
    name: p.string().length(255),
    cap: p.decimal().precision(12).scale(4).nullable(),
    floor: p.decimal().precision(12).scale(4).nullable(),
    sortOrder: p.integer().default(0),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_score_groups_name_not_blank', expression: `btrim(name) <> ''` },
    // floor above cap would leave the aggregator two defensible answers;
    // negative values stay legal, deduction groups are real
    {
      name: 'chk_score_groups_floor_le_cap',
      expression: 'floor IS NULL OR cap IS NULL OR floor <= cap',
    },
  ],
  indexes: [
    {
      name: 'uq_score_groups_tenant_id_id',
      expression:
        'create unique index uq_score_groups_tenant_id_id on score_groups (tenant_id, id)',
    },
    // the target of every same-batch reference to a group
    {
      name: 'uq_score_groups_tenant_batch_id',
      expression:
        'create unique index uq_score_groups_tenant_batch_id on score_groups (tenant_id, batch_id, id)',
    },
    {
      name: 'idx_score_groups_tenant_batch_sort',
      expression:
        'create index idx_score_groups_tenant_batch_sort on score_groups (tenant_id, batch_id, sort_order)',
    },
  ],
})

/**
 * One question a batch asks - a light identity whose actual configuration
 * lives in immutable revisions.
 *
 * current_revision_id is what a *new* entry decodes against; an existing
 * entry decodes against the revision it recorded, whatever the item says
 * today. Nullable only for the instant between inserting the item and its
 * first revision; the service keeps it set from then on.
 */
export const AssessmentItem = defineEntity({
  name: 'AssessmentItem',
  tableName: 'assessment_items',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_items_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    // which driver interprets this item's config and payloads
    itemType: p.string().length(63),
    title: p.string().length(255),
    currentRevisionId: p.uuid().nullable(),
    scoreGroupId: p.uuid(),
    // how many entries one participant may hold; null is unlimited
    maxEntries: p.integer().nullable(),
    sortOrder: p.integer().default(0),
    status: p.string().length(16).defaultRaw(`'draft'`),
    voidedAt: p.datetime().nullable(),
    voidedBy: p.uuid().nullable(),
    voidReason: p.string().length(500).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_assessment_items_item_type_format',
      expression: `item_type ~ '^[a-z0-9]+(?:[.-][a-z0-9]+)*$'`,
    },
    { name: 'chk_assessment_items_title_not_blank', expression: `btrim(title) <> ''` },
    {
      name: 'chk_assessment_items_status',
      expression: `status IN ('draft', 'active', 'voided')`,
    },
    {
      name: 'chk_assessment_items_max_entries_positive',
      expression: 'max_entries IS NULL OR max_entries >= 1',
    },
    // voiding is an act with an actor, a time and a non-blank reason; an
    // active row carries none of them. Spelled as two full arms because the
    // equality form has a hole: with the right side false, an active row
    // with a stray voided_at also makes the left side false, and false =
    // false passes
    {
      name: 'chk_assessment_items_void_state_shape',
      expression: `(status <> 'voided' AND voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR (status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL AND btrim(void_reason) <> '')`,
    },
  ],
  indexes: [
    {
      name: 'uq_assessment_items_tenant_id_id',
      expression:
        'create unique index uq_assessment_items_tenant_id_id on assessment_items (tenant_id, id)',
    },
    {
      name: 'uq_assessment_items_tenant_batch_id',
      expression:
        'create unique index uq_assessment_items_tenant_batch_id on assessment_items (tenant_id, batch_id, id)',
    },
    {
      name: 'idx_assessment_items_tenant_batch_group',
      expression:
        'create index idx_assessment_items_tenant_batch_group on assessment_items (tenant_id, batch_id, score_group_id, sort_order)',
    },
  ],
})

/**
 * One saved configuration of an item, immutable from the moment it exists.
 *
 * Entry revisions and score runs cite these by id, which is what lets an
 * administrator change a question without changing what already-submitted
 * answers mean. There is deliberately no update path: fixing a config is
 * appending the next revision.
 */
export const AssessmentItemRevision = defineEntity({
  name: 'AssessmentItemRevision',
  tableName: 'assessment_item_revisions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('assessment_item_revisions_tenant_id_tenants_id_fkey'),
    itemId: p.uuid(),
    revisionNo: p.integer(),
    // who may create entries on this configuration: participants filing for
    // themselves, staff recording an administrative fact, or both - a list,
    // because a question may take either door. Empty for a derived question
    // nobody files at all.
    entryChannels: p.json<string[]>(),
    formConfig: p.json<Record<string, unknown>>(),
    scoringConfig: p.json<Record<string, unknown>>(),
    // The compiled execution plan for this revision's arithmetic: server
    // generated, never submitted, and never rewritten - what an entry was
    // scored by has to be a fact, not a re-derivation.
    scoringPlan: p.json<Record<string, unknown>>(),
    reviewPolicy: p.json<Record<string, unknown>>(),
    displayConfig: p.json<Record<string, unknown>>(),
    /** what other plugins kept of the question as this was saved, each under its own name */
    parts: p.json<Record<string, unknown>>().defaultRaw(`'{}'::jsonb`),
    createdBy: p.uuid(),
    reason: p.string().length(500).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_assessment_item_revisions_no_positive',
      expression: 'revision_no >= 1',
    },
  ],
  indexes: [
    {
      name: 'uq_assessment_item_revisions_tenant_id_id',
      expression:
        'create unique index uq_assessment_item_revisions_tenant_id_id on assessment_item_revisions (tenant_id, id)',
    },
    {
      name: 'uq_assessment_item_revisions_tenant_item_no',
      expression:
        'create unique index uq_assessment_item_revisions_tenant_item_no on assessment_item_revisions (tenant_id, item_id, revision_no)',
    },
    // the target of "this revision must belong to this item" references
    {
      name: 'uq_assessment_item_revisions_tenant_item_id',
      expression:
        'create unique index uq_assessment_item_revisions_tenant_item_id on assessment_item_revisions (tenant_id, item_id, id)',
    },
  ],
})
