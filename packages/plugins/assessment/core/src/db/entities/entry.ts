import { defineEntity } from '@mikro-orm/core'
import { CODE, p, tenantKeyOf, tenantOf } from './columns.ts'

/**
 * One person's one claim on one item - the business identity, kept light.
 *
 * Content lives in revisions and judgment lives in review instances; what
 * this row holds is whose claim it is and where the claim stands. The status
 * is a projection of the review history, updated in the same transaction as
 * the event that moves it.
 */
export const Entry = defineEntity({
  name: 'Entry',
  tableName: 'entries',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('entries_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    itemId: p.uuid(),
    participantId: p.uuid(),
    currentRevisionId: p.uuid().nullable(),
    /**
     * The version last handed to the institution (ruling of 2026-09-29):
     * set by submitting, by a rule approving at submission, and by an
     * administrative write, never cleared. Its owner reads the current
     * version, which after a return is the one on their desk; everybody
     * else reads this one, and a claim without it - a draft never sent -
     * is nobody's business but its owner's.
     */
    lastSubmittedRevisionId: p.uuid().nullable(),
    // the latest round, while one is open; history stays on the instances
    currentReviewInstanceId: p.uuid().nullable(),
    // what the institution currently recognises this claim as. An approved
    // entry has one; a reopened or overturned one keeps the last, because
    // "what was decided" does not stop being true while it is reconsidered
    currentRecognitionId: p.uuid().nullable(),
    status: p.string().length(16).defaultRaw(`'draft'`),
    /**
     * Until when a claim sent back may be revised, handed in again or given
     * up, whatever stage the round is in (§32.120). It stands from the
     * return until the claim is handed in again, given up, or refused for
     * having run out - through the draft its owner makes of it in between.
     */
    reviseBy: p.datetime().nullable(),
    // how the claim came to exist - self-filed, proxied, recorded by staff -
    // always derived by the server, never accepted from a client
    source: p.string().length(16),
    /**
     * The unread-dot pair (§32.72): a monotonic bumped in the same
     * transaction as any external change its owner should hear about, and
     * the mark of how far the owner has seen. `attention > seen` is the dot.
     * Revisions rather than timestamps: two writers racing on a clock give
     * wrong answers a counter cannot.
     */
    participantAttentionRevision: p.integer().default(0),
    participantSeenRevision: p.integer().default(0),
    createdAt: p.datetime().defaultRaw('now()'),
    updatedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_entries_attention',
      expression: `participant_seen_revision >= 0 AND participant_attention_revision >= participant_seen_revision`,
    },
    // an approved claim has been recognised as something, even if that
    // something is the empty recognition a fixed question needs. The reverse
    // is deliberately NOT stated: a reopened or rejected entry keeps its
    // last determination as history, and the scorer ignores it by status
    {
      name: 'chk_entries_approved_has_recognition',
      expression: `status <> 'approved' OR current_recognition_id IS NOT NULL`,
    },
    // A claim anybody has judged, is judging or has sent back was handed in.
    // Only a draft (never sent, or taken back and being revised) and a claim
    // given up can be without it.
    {
      name: 'chk_entries_handed_in',
      expression: `status IN ('draft', 'voided') OR last_submitted_revision_id IS NOT NULL`,
    },
    {
      name: 'chk_entries_status',
      // needs_revision is not a rejection: it is what an administrator's
      // intervention or a configuration change leaves behind, and counting
      // it as one would put every such change into the rejection rate
      // (§32.62)
      expression: `status IN ('draft', 'in_review', 'needs_revision', 'approved', 'rejected', 'voided')`,
    },
    {
      name: 'chk_entries_source',
      expression: `source IN ('self', 'proxy', 'record', 'import', 'system')`,
    },
    // only a claim that is back with its owner runs out of time. Spelled
    // without an IN-list, which the generator mangles when it adds a check
    // to a table that is there already
    {
      name: 'chk_entries_revise_by',
      expression: `revise_by IS NULL OR status = 'needs_revision' OR status = 'draft'`,
    },
  ],
  indexes: [
    {
      name: 'uq_entries_tenant_id_id',
      expression: 'create unique index uq_entries_tenant_id_id on entries (tenant_id, id)',
    },
    // the target of the revision item-binding key: a revision names its entry
    // together with that entry's item, and this is what makes the pair
    // checkable
    // the target of "this row belongs to that round's entry" references
    {
      name: 'uq_entries_tenant_batch_id',
      expression:
        'create unique index uq_entries_tenant_batch_id on entries (tenant_id, batch_id, id)',
    },
    {
      name: 'uq_entries_tenant_id_item',
      expression:
        'create unique index uq_entries_tenant_id_item on entries (tenant_id, id, item_id)',
    },
    // the target of the import row's participant-binding key: a row names
    // its entry together with the person that entry is about
    {
      name: 'uq_entries_tenant_id_participant',
      expression:
        'create unique index uq_entries_tenant_id_participant on entries (tenant_id, id, participant_id)',
    },
    // one participant's entries on one item: the max_entries count and the
    // filing screen both read down this path
    {
      name: 'idx_entries_tenant_batch_participant_item',
      expression:
        'create index idx_entries_tenant_batch_participant_item on entries (tenant_id, batch_id, participant_id, item_id)',
    },
    {
      name: 'idx_entries_tenant_batch_item_status',
      expression:
        'create index idx_entries_tenant_batch_item_status on entries (tenant_id, batch_id, item_id, status)',
    },
    // the few claims with a deadline running, by when it is: the sweep that
    // ends them looks here, across every round
    {
      name: 'idx_entries_revise_by',
      expression:
        'create index idx_entries_revise_by on entries (revise_by) where (revise_by IS NOT NULL)',
    },
  ],
})

/**
 * What happened to a claim that no review round can explain.
 *
 * A claim's story is otherwise told by its rounds: submitted, judged, ended.
 * But an approved claim sent back because the question changed under it has
 * no open round to record that in, and writing it into the rejections would
 * mean an administrator's edit shows up in the rejection rate. So the entry
 * itself gets a log, append-only like every other one here.
 */
export const EntryEvent = defineEntity({
  name: 'EntryEvent',
  tableName: 'entry_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('entry_events_tenant_id_tenants_id_fkey'),
    entryId: p.uuid(),
    kind: p.string().length(31),
    /** null when nobody in particular did it - a sweep, a scheduled step */
    actorId: p.uuid().nullable(),
    reason: p.string().length(500).nullable(),
    /**
     * The item revision that caused this, when a configuration change did.
     * Null for an intervention somebody performed by hand.
     */
    causeRevisionId: p.uuid().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [{ name: 'chk_entry_events_kind_format', expression: `kind ~ ${CODE}` }],
  indexes: [
    // the target of "this appeal contests that entry's revocation"
    // references, which is what stops an appeal naming another entry's event
    {
      name: 'uq_entry_events_tenant_entry_id',
      expression:
        'create unique index uq_entry_events_tenant_entry_id on entry_events (tenant_id, entry_id, id)',
    },
    {
      name: 'idx_entry_events_tenant_entry_created',
      expression:
        'create index idx_entry_events_tenant_entry_created on entry_events (tenant_id, entry_id, created_at)',
    },
  ],
})

/**
 * What was actually said, each time it was said.
 *
 * The payload decodes against item_revision_id - the configuration that was
 * current when this revision was written - and never against the item's
 * latest. actor and subject are distinct on purpose: a proxy filing records
 * who typed and who it is about, and neither is ever client-supplied.
 */
export const EntryRevision = defineEntity({
  name: 'EntryRevision',
  tableName: 'entry_revisions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('entry_revisions_tenant_id_tenants_id_fkey'),
    entryId: p.uuid(),
    // the entry's own item, repeated here so the pair of keys below can hold
    // "item_revision_id is a revision of that item" without a service if
    itemId: p.uuid(),
    itemRevisionId: p.uuid(),
    revisionNo: p.integer(),
    payload: p.json<Record<string, unknown>>(),
    actorId: p.uuid(),
    subjectId: p.uuid(),
    source: p.string().length(16),
    note: p.string().length(500).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_entry_revisions_no_positive', expression: 'revision_no >= 1' },
    {
      name: 'chk_entry_revisions_source',
      expression: `source IN ('self', 'proxy', 'record', 'import', 'system')`,
    },
    {
      // a record is one person writing a fact about another; a filing about
      // yourself is every OTHER source's normal case
      // two arms, no IN-list: the schema generator mangles IN inside a
      // check expression (see the engineering notes), and the migration
      // spells it the same way so the two lineages stay byte-comparable
      name: 'chk_entry_revisions_record_two_people',
      expression: `(source <> 'record' AND source <> 'import') OR actor_id <> subject_id`,
    },
  ],
  indexes: [
    {
      name: 'uq_entry_revisions_tenant_id_id',
      expression:
        'create unique index uq_entry_revisions_tenant_id_id on entry_revisions (tenant_id, id)',
    },
    {
      name: 'uq_entry_revisions_tenant_entry_no',
      expression:
        'create unique index uq_entry_revisions_tenant_entry_no on entry_revisions (tenant_id, entry_id, revision_no)',
    },
    // the target of "this revision must belong to this entry" references
    {
      name: 'uq_entry_revisions_tenant_entry_id',
      expression:
        'create unique index uq_entry_revisions_tenant_entry_id on entry_revisions (tenant_id, entry_id, id)',
    },
  ],
})

/**
 * What the institution decided, each time it decided it.
 *
 * Not a corrected filing: the student's evidence stays exactly as they wrote
 * it, forever, and this is the separate fact of what review made of it. The
 * two are different questions - "what was claimed" and "what was
 * recognised" - and a system that answers both with one row can never
 * explain a downgrade.
 *
 * Append-only, like every other decision here. A second determination
 * supersedes the first by pointing at it; nothing ever updates a row of this
 * table, which is what lets an appeal be explained as "provincial, then
 * national" rather than as a value that changed.
 *
 * `values` is keyed by recognition id, never by a calculator's parameter
 * name: parameter names belong to one version of one function, and these
 * facts outlive both.
 */
export const EntryRecognition = defineEntity({
  name: 'EntryRecognition',
  tableName: 'entry_recognitions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('entry_recognitions_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    entryId: p.uuid(),
    /** the filing this determination was made against */
    entryRevisionId: p.uuid(),
    itemId: p.uuid(),
    /** the configuration whose recognition contract this was determined under */
    itemRevisionId: p.uuid(),
    values: p.json<Record<string, unknown>>(),
    /** where the determination came from; scoring never asks */
    source: p.string().length(16),
    reviewInstanceId: p.uuid().nullable(),
    reviewEventId: p.uuid().nullable(),
    /** the determination this one replaces, if it replaced one */
    supersedesId: p.uuid().nullable(),
    createdBy: p.uuid().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_entry_recognitions_source',
      // redetermination: a member of staff holding the power to re-determine
      // a concluded claim, outside any round (ruling of 2026-09-25)
      expression: `source IN ('review', 'record', 'import', 'system', 'redetermination')`,
    },
    {
      // an object of recognised facts, never a list or a bare number that
      // would later read as one
      name: 'chk_entry_recognitions_values_object',
      expression: `jsonb_typeof(values) = 'object'`,
    },
    // a determination made by review names the round and the word that made
    // it; one made any other way names neither, rather than half a story
    {
      name: 'chk_entry_recognitions_review_shape',
      expression: `(source <> 'review' AND review_instance_id IS NULL AND review_event_id IS NULL)
        OR (source = 'review' AND review_instance_id IS NOT NULL AND review_event_id IS NOT NULL)`,
    },
  ],
  indexes: [
    {
      name: 'uq_entry_recognitions_tenant_id_id',
      expression:
        'create unique index uq_entry_recognitions_tenant_id_id on entry_recognitions (tenant_id, id)',
    },
    // the target of "this determination belongs to that entry" references,
    // which is what stops an entry pointing at another entry's recognition
    {
      name: 'uq_entry_recognitions_tenant_entry_id',
      expression:
        'create unique index uq_entry_recognitions_tenant_entry_id on entry_recognitions (tenant_id, entry_id, id)',
    },
    {
      // one word, one determination: the same approval cannot be the origin
      // of two formal recognitions
      name: 'uq_entry_recognitions_review_event',
      expression:
        'create unique index uq_entry_recognitions_review_event on entry_recognitions (tenant_id, review_event_id) where review_event_id is not null',
    },
    {
      // and the trail is a line, not a tree: one determination has at most
      // one successor
      name: 'uq_entry_recognitions_supersedes',
      expression:
        'create unique index uq_entry_recognitions_supersedes on entry_recognitions (tenant_id, supersedes_id) where supersedes_id is not null',
    },
    {
      name: 'idx_entry_recognitions_tenant_entry_created',
      expression:
        'create index idx_entry_recognitions_tenant_entry_created on entry_recognitions (tenant_id, entry_id, created_at)',
    },
  ],
})

/**
 * Which attachments a revision cites, as rows rather than an array column.
 *
 * The payload still names attachment ids field by field; this table is what
 * makes those names enforceable - a real foreign key into storage, a reverse
 * path for authorization, and a stable order.
 */
export const EntryRevisionAttachment = defineEntity({
  name: 'EntryRevisionAttachment',
  tableName: 'entry_revision_attachments',
  properties: {
    tenantId: tenantKeyOf('entry_revision_attachments_tenant_id_tenants_id_fkey'),
    revisionId: p.uuid().primary(),
    attachmentId: p.uuid().primary(),
    position: p.integer(),
  },
  checks: [
    {
      name: 'chk_entry_revision_attachments_position_non_negative',
      expression: 'position >= 0',
    },
  ],
  indexes: [
    {
      name: 'uq_entry_revision_attachments_tenant_revision_position',
      expression:
        'create unique index uq_entry_revision_attachments_tenant_revision_position on entry_revision_attachments (tenant_id, revision_id, position)',
    },
    // the reverse question: which revisions cite this attachment
    {
      name: 'idx_entry_revision_attachments_tenant_attachment',
      expression:
        'create index idx_entry_revision_attachments_tenant_attachment on entry_revision_attachments (tenant_id, attachment_id)',
    },
  ],
})
