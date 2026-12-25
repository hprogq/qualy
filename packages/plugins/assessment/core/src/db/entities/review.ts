import { defineEntity } from '@mikro-orm/core'
import type { ResolvedPolicy } from '../../review/chain.ts'
import { CODE, p, tenantKeyOf, tenantOf } from './columns.ts'

/**
 * One formal round of judgment over one revision of one entry.
 *
 * A row per submission, never reused: withdrawing and resubmitting opens a
 * new round with its own history. The chain the round walks was resolved
 * from frozen lineage at submit time and snapshotted into effective_policy;
 * the current_* columns are the projection the inbox joins against, and
 * they carry no foreign keys because completed rounds are history and
 * history must not pin the org tree.
 */
export const ReviewInstance = defineEntity({
  name: 'ReviewInstance',
  tableName: 'review_instances',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_instances_tenant_id_tenants_id_fkey'),
    entryId: p.uuid(),
    // the exact revision under judgment, frozen for the whole round
    revisionId: p.uuid(),
    roundNo: p.integer(),
    origin: p.string().length(16),
    initiator: p.string().length(16),
    /**
     * Which version of the question's review policy this round is walking.
     *
     * Not the version the judged filing was written under. Those are two
     * different facts about one round: what is being judged, and by what
     * procedure. A round opened today follows the procedure in force today,
     * which is what lets an administrator fix a level nobody holds by
     * editing the question rather than by asking every waiting student to
     * refile (§32.62).
     */
    policyRevisionId: p.uuid(),
    // and which version of the recognition contract it determines under.
    // The same revision as the policy today, and a separate fact anyway:
    // what a round asks a reviewer to determine and what procedure it walks
    // are two things that will not always move together
    recognitionRevisionId: p.uuid(),
    /** the round this one replaced, when a policy change opened it */
    supersedesInstanceId: p.uuid().nullable(),
    /** the decision being contested, when this round is an appeal against one */
    appealedInstanceId: p.uuid().nullable(),
    /**
     * The determination being contested, when no round produced it.
     *
     * An administrative record is approved as it is written, so there is no
     * round to name - and a student who disagrees with a penalty has to be
     * able to say so against the determination itself.
     */
    appealedRecognitionId: p.uuid().nullable(),
    /**
     * The revocation being contested, when a member of staff re-determined
     * an approved claim as not recognised. A revocation writes no
     * determination to name, so the entry event that records it is the
     * conclusion an appeal stands against.
     */
    appealedEventId: p.uuid().nullable(),
    // both routes, resolved once against this participant's frozen lineage
    // and frozen with the round
    effectivePolicy: p.json<ResolvedPolicy>(),
    currentRoute: p.string().length(16).defaultRaw(`'normal'`),
    /** the step by its permanent name, never by its position (§32.62) */
    currentStageId: p.string().length(63),
    state: p.string().length(31).defaultRaw(`'active'`),
    /**
     * Why nobody can act, whenever nobody can. One of `no-assignee` (the
     * stage's roles have no accepted holder), `no-independent-reviewer`
     * (holders exist, but every one of them already judged an earlier step
     * of this round), `panel-seat-unfilled` (a seat of the sitting panel
     * has nobody eligible left to take it). For the administrator's alert
     * panel: a blocked round that cannot say why reads as a staffing gap
     * even when it is a conflict rule doing exactly its job.
     */
    blockedReason: p.string().length(31).nullable(),
    outcome: p.string().length(31).nullable(),
    currentRoleIds: p.array().columnType('uuid[]'),
    /**
     * The unit the round is standing at, or nothing when the step it is
     * standing at resolved to no unit at all.
     *
     * Nullable because a `nearestRole` step nobody holds anywhere on this
     * participant's lineage must BLOCK rather than be stepped over (ADR 0007,
     * §32.62 clause eight): the round has to be recordable where it stopped,
     * and there is no unit to name. Only that shape is allowed open - the
     * check below ties a missing unit to a round blocked for want of an
     * assignee, or to one that ended standing there - so nothing else can
     * quietly lose its place.
     */
    currentNodeId: p.uuid().nullable(),
    currentNodePath: p.string().type('ltree').nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    completedAt: p.datetime().nullable(),
  },
  checks: [
    { name: 'chk_review_instances_round_positive', expression: 'round_no >= 1' },
    {
      name: 'chk_review_instances_appealed_one',
      // an appeal contests exactly one conclusion - a round, a
      // determination made without one, or a revocation - and so does a
      // reopening, which is staff contesting it on the participant's behalf;
      // nothing else carries a target at all
      expression: `((origin = 'appeal' OR origin = 'reopen') AND num_nonnulls(appealed_instance_id, appealed_recognition_id, appealed_event_id) = 1) OR (origin <> 'appeal' AND origin <> 'reopen' AND appealed_instance_id IS NULL AND appealed_recognition_id IS NULL AND appealed_event_id IS NULL)`,
    },
    {
      name: 'chk_review_instances_origin',
      // reroute: the same filing, walked again under a newer policy because
      // an administrator said so. A new round rather than an edit to the old
      // one, so "why did it go there" survives (§32.62)
      expression: `origin IN ('initial', 'appeal', 'reopen', 'reroute')`,
    },
    {
      name: 'chk_review_instances_initiator',
      expression: `initiator IN ('participant', 'staff')`,
    },
    {
      name: 'chk_review_instances_route',
      expression: `current_route IN ('normal', 'escalation')`,
    },
    {
      name: 'chk_review_instances_state',
      // awaiting_supplement is an open state: the round paused itself to ask
      // the person who filed for more backing, and it holds the entry's one
      // open-round slot while it waits (§32.65 ⑤)
      expression: `state IN ('active', 'blocked', 'awaiting_supplement', 'completed')`,
    },
    // a completed round says when and how it ended; an open one says neither.
    // The open arm is spelled <> 'completed' rather than IN ('active',
    // 'blocked') - the state check above already bounds the values, and the
    // generator mangles IN-lists when adding a check to an existing table
    // (the array cast comes back as a bare [], which is not sql)
    {
      name: 'chk_review_instances_lifecycle_shape',
      expression: `(state <> 'completed' AND completed_at IS NULL AND outcome IS NULL) OR (state = 'completed' AND completed_at IS NOT NULL AND outcome IS NOT NULL)`,
    },
    // a blocked round always says why, and only a blocked round says
    // anything. Spelled as two arms rather than an IN-list for the same
    // generator reason as the lifecycle shape; the value set is the
    // writers' discipline
    {
      name: 'chk_review_instances_blocked_reason_shape',
      expression: `(state <> 'blocked' AND blocked_reason IS NULL) OR (state = 'blocked' AND blocked_reason IS NOT NULL)`,
    },
    // the unit and its path go together, and a round with neither is one
    // stopped at a step that resolved to nobody - or one that ended there,
    // which keeps its last place like any other ended round. Every other
    // open state names where it is standing.
    {
      name: 'chk_review_instances_standing_place',
      expression: `((current_node_id IS NULL) = (current_node_path IS NULL)) AND (current_node_id IS NOT NULL OR state = 'completed' OR (state = 'blocked' AND blocked_reason = 'no-assignee'))`,
    },
  ],
  indexes: [
    {
      name: 'uq_review_instances_tenant_id_id',
      expression:
        'create unique index uq_review_instances_tenant_id_id on review_instances (tenant_id, id)',
    },
    {
      name: 'uq_review_instances_tenant_entry_round',
      expression:
        'create unique index uq_review_instances_tenant_entry_round on review_instances (tenant_id, entry_id, round_no)',
    },
    // the target of "this round must belong to this entry" references
    {
      name: 'uq_review_instances_tenant_entry_id',
      expression:
        'create unique index uq_review_instances_tenant_entry_id on review_instances (tenant_id, entry_id, id)',
    },
    // one open round per entry, held by the database rather than by a guard
    // in whatever code path happens to submit: a double-click and a race both
    // land here
    {
      name: 'uq_review_instances_open_entry',
      // spelled the way pg_get_indexdef reports it back: the comparator pairs
      // expression indexes textually, and any prettier spelling of this
      // predicate diffs against its own introspection forever
      expression: `create unique index uq_review_instances_open_entry on review_instances (entry_id) where ((state)::text = ANY ((ARRAY['active'::character varying, 'blocked'::character varying, 'awaiting_supplement'::character varying])::text[]))`,
    },
    // One participant appeal per conclusion (rulings of 2026-09-25): a
    // conclusion is contested by at most one appeal that reached a
    // conclusion of its own. An appeal the system ended (voided question,
    // excluded participant, re-determination, a reroute that replaced it)
    // spent nothing. A re-routed appeal carries its target on to the round
    // that replaces it, and only the round that concludes is counted.
    // Spelled as pg_get_indexdef reports it, for the same reason as above.
    {
      name: 'uq_review_instances_appeal_of_instance',
      expression: `create unique index uq_review_instances_appeal_of_instance on review_instances (tenant_id, appealed_instance_id) where (((origin)::text = 'appeal'::text) AND ((state)::text = 'completed'::text) AND ((outcome)::text = ANY ((ARRAY['approved'::character varying, 'rejected'::character varying])::text[])))`,
    },
    {
      name: 'uq_review_instances_appeal_of_recognition',
      expression: `create unique index uq_review_instances_appeal_of_recognition on review_instances (tenant_id, appealed_recognition_id) where (((origin)::text = 'appeal'::text) AND ((state)::text = 'completed'::text) AND ((outcome)::text = ANY ((ARRAY['approved'::character varying, 'rejected'::character varying])::text[])))`,
    },
    {
      name: 'uq_review_instances_appeal_of_event',
      expression: `create unique index uq_review_instances_appeal_of_event on review_instances (tenant_id, appealed_event_id) where (((origin)::text = 'appeal'::text) AND ((state)::text = 'completed'::text) AND ((outcome)::text = ANY ((ARRAY['approved'::character varying, 'rejected'::character varying])::text[])))`,
    },
    // the inbox join: open rounds standing at my node
    {
      name: 'idx_review_instances_inbox',
      expression:
        'create index idx_review_instances_inbox on review_instances (tenant_id, state, current_node_id)',
    },
  ],
})

/**
 * What happened in a round, in order, forever.
 *
 * Events are the audit trail and the appeal record; the instance columns are
 * a projection of them, updated in the same transaction. A rejection's
 * suggested payload rides here too - advice shown read-only to the student,
 * never a revision of the entry itself.
 */
export const ReviewEvent = defineEntity({
  name: 'ReviewEvent',
  tableName: 'review_events',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_events_tenant_id_tenants_id_fkey'),
    reviewInstanceId: p.uuid(),
    kind: p.string().length(31),
    /**
     * Where the round was standing when this was said. Null on events that
     * belong to the round rather than to a step, and on everything recorded
     * before rounds had two routes. Without it, "which level approved this"
     * stops being answerable the moment a round is re-routed onto a new
     * policy, because position no longer identifies anything.
     */
    route: p.string().length(16).nullable(),
    stageId: p.string().length(63).nullable(),
    actorId: p.uuid().nullable(),
    // the reason picked from the batch's list, copied here twice: by the
    // identity it is counted by, and in the words it had then, which the
    // event keeps saying whatever becomes of the list
    reasonId: p.string().length(63).nullable(),
    reason: p.string().length(100).nullable(),
    comment: p.text().nullable(),
    suggestedPayload: p.json<Record<string, unknown>>().nullable(),
    // what this word determined, when it determined anything: an approval
    // carries the complete recognition, a refusal or a referral carries
    // none, and the reason is required only when the determination changed
    recognitionPayload: p.json<Record<string, unknown>>().nullable(),
    recognitionReason: p.text().nullable(),
    recognitionHash: p.string().length(64).nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [{ name: 'chk_review_events_kind_format', expression: `kind ~ ${CODE}` }],
  indexes: [
    {
      name: 'idx_review_events_tenant_instance_created',
      expression:
        'create index idx_review_events_tenant_instance_created on review_events (tenant_id, review_instance_id, created_at)',
    },
    // the target of "this word was spoken in that round" references
    {
      name: 'uq_review_events_tenant_instance_id',
      expression:
        'create unique index uq_review_events_tenant_instance_id on review_events (tenant_id, review_instance_id, id)',
    },
  ],
})

/**
 * One sitting of several reviewers judging one step together (§32.66).
 *
 * Opened when a round enters an escalation stage whose quorum is `all`,
 * constituted from whoever is eligible at that moment: the seat count is
 * the panel's frozen denominator, and organizational change afterwards can
 * refill a seat but never grow or shrink the sitting. `superseded` is a
 * panel dissolved without a resolution - the round left it (withdrawn,
 * rerouted) or its evidence changed under it (a supplement answered), and
 * its votes stay readable as history that counted for nothing.
 */
export const ReviewPanel = defineEntity({
  name: 'ReviewPanel',
  tableName: 'review_panels',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_panels_tenant_id_tenants_id_fkey'),
    reviewInstanceId: p.uuid(),
    route: p.string().length(16),
    stageId: p.string().length(63),
    /** how many independent judgments this sitting takes; frozen at creation */
    seatCount: p.integer(),
    state: p.string().length(16).defaultRaw(`'open'`),
    /** what the completed sitting amounted to; null until it resolves */
    resolution: p.string().length(16).nullable(),
    // the one determination this sitting is voting on. Frozen by the first
    // ballot: three reviewers approving three different recognitions is not
    // a decision anybody could act on, so the panel votes on one text
    recognitionPayload: p.json<Record<string, unknown>>().nullable(),
    recognitionHash: p.string().length(64).nullable(),
    // why the frozen proposal differs from what the sitting inherited. Kept
    // beside the proposal rather than on a ballot: the sitting votes on one
    // text and one explanation, and the word that ends the round carries
    // both. Without it a panel's correction reaches the record as a changed
    // determination nobody explained.
    recognitionReason: p.text().nullable(),
    recognitionLockedAt: p.datetime().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    closedAt: p.datetime().nullable(),
  },
  checks: [
    { name: 'chk_review_panels_seat_count_positive', expression: 'seat_count >= 1' },
    {
      name: 'chk_review_panels_state',
      expression: `state IN ('open', 'resolved', 'superseded')`,
    },
    // Resolved says what and when; superseded says only when; open says
    // neither. The resolution's value set ('approved' | 'escalated') is the
    // writers' discipline rather than an arm here: an IN-list inside a
    // compound check comes back from the generator as broken array sql
    {
      name: 'chk_review_panels_lifecycle_shape',
      expression: `(state = 'open' AND resolution IS NULL AND closed_at IS NULL) OR (state = 'resolved' AND resolution IS NOT NULL AND closed_at IS NOT NULL) OR (state = 'superseded' AND resolution IS NULL AND closed_at IS NOT NULL)`,
    },
  ],
  indexes: [
    {
      name: 'uq_review_panels_tenant_id_id',
      expression:
        'create unique index uq_review_panels_tenant_id_id on review_panels (tenant_id, id)',
    },
    // one sitting at a time: the round stands at one stage, and its stage
    // holds one open panel - held by the database, not by the writer's care
    {
      name: 'uq_review_panels_open_instance',
      expression: `create unique index uq_review_panels_open_instance on review_panels (review_instance_id) where ((state)::text = 'open'::text)`,
    },
    {
      name: 'idx_review_panels_tenant_instance',
      expression:
        'create index idx_review_panels_tenant_instance on review_panels (tenant_id, review_instance_id)',
    },
  ],
})

/**
 * Who holds one seat of a panel, for as long as they hold it.
 *
 * Append-only per occupancy: a member who loses eligibility before voting
 * has the row ended (`ended_reason`), and a replacement is a new row on the
 * same seat - the seat's story stays readable. A seat whose occupant voted
 * never ends: the vote made it history.
 */
export const ReviewPanelAssignment = defineEntity({
  name: 'ReviewPanelAssignment',
  tableName: 'review_panel_assignments',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_panel_assignments_tenant_id_tenants_id_fkey'),
    panelId: p.uuid(),
    seatNo: p.integer(),
    /** who sits there; a historical fact, deliberately without a foreign key */
    userId: p.uuid(),
    assignedAt: p.datetime().defaultRaw('now()'),
    endedAt: p.datetime().nullable(),
    endedReason: p.string().length(31).nullable(),
  },
  checks: [
    { name: 'chk_review_panel_assignments_seat_positive', expression: 'seat_no >= 1' },
    {
      name: 'chk_review_panel_assignments_ended_shape',
      expression: `(ended_at IS NULL AND ended_reason IS NULL) OR (ended_at IS NOT NULL AND ended_reason IS NOT NULL)`,
    },
  ],
  indexes: [
    {
      name: 'uq_review_panel_assignments_tenant_id_id',
      expression:
        'create unique index uq_review_panel_assignments_tenant_id_id on review_panel_assignments (tenant_id, id)',
    },
    // one current occupant per seat, one seat per person - the two races a
    // concurrent claim can run, both lost at the index
    {
      name: 'uq_review_panel_assignments_live_seat',
      expression:
        'create unique index uq_review_panel_assignments_live_seat on review_panel_assignments (panel_id, seat_no) where (ended_at IS NULL)',
    },
    {
      name: 'uq_review_panel_assignments_live_user',
      expression:
        'create unique index uq_review_panel_assignments_live_user on review_panel_assignments (panel_id, user_id) where (ended_at IS NULL)',
    },
    {
      name: 'idx_review_panel_assignments_tenant_panel',
      expression:
        'create index idx_review_panel_assignments_tenant_panel on review_panel_assignments (tenant_id, panel_id)',
    },
  ],
})

/**
 * One member's judgment, cast once and never edited (§32.66).
 *
 * The authority on panel opinions: events narrate, votes count. Losing a
 * role after voting does not reach back here - permission answers whether a
 * new act may happen, never whether a past lawful one still counts.
 */
export const ReviewVote = defineEntity({
  name: 'ReviewVote',
  tableName: 'review_votes',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_votes_tenant_id_tenants_id_fkey'),
    panelId: p.uuid(),
    assignmentId: p.uuid(),
    voterUserId: p.uuid(),
    decision: p.string().length(16),
    /** which determination this ballot was cast on; null for a refusal that came before any */
    recognitionHash: p.string().length(64).nullable(),
    /** the reason the voter picked: its identity, and its words at the time */
    reasonId: p.string().length(63).nullable(),
    reason: p.string().length(100).nullable(),
    comment: p.text().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_review_votes_decision',
      expression: `decision IN ('approve', 'reject')`,
    },
  ],
  indexes: [
    // a seat occupancy speaks at most once
    {
      name: 'uq_review_votes_assignment',
      expression: 'create unique index uq_review_votes_assignment on review_votes (assignment_id)',
    },
    {
      name: 'idx_review_votes_tenant_panel',
      expression:
        'create index idx_review_votes_tenant_panel on review_votes (tenant_id, panel_id)',
    },
  ],
})

/**
 * A reviewer asking for more backing without moving the round (§32.65 ⑤).
 *
 * The boundary it sits on: changing WHAT was claimed goes through rejection
 * and a new revision; adding to WHY it should be believed goes through here,
 * and the judged revision is never touched. The asked-for pieces live in
 * `requirements` - a deliberately small builder of text and file asks, so a
 * supplement can never grow into a second form the filing was not written
 * under. The open request itself is the participant's whole capability to
 * answer: no phase gate, because a round that paused itself to ask must not
 * have the answer locked out by whatever the calendar did since.
 */
export const ReviewSupplementRequest = defineEntity({
  name: 'ReviewSupplementRequest',
  tableName: 'review_supplement_requests',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_supplement_requests_tenant_id_tenants_id_fkey'),
    reviewInstanceId: p.uuid(),
    requestNo: p.integer(),
    /** who asked; a historical fact, deliberately without a foreign key */
    requestedBy: p.uuid(),
    /** what is wanted and why, said to the person who filed */
    instructions: p.text(),
    /** [{key, label, kind: 'text'|'file', required}] - text and file only */
    requirements: p.json<readonly Record<string, unknown>[]>(),
    /**
     * Until when it may be answered; nothing where the round set no
     * deadlines as it was asked. Never moved afterwards, so it is also when
     * an ask that ran out ended (`overdue`).
     */
    dueAt: p.datetime().nullable(),
    status: p.string().length(16).defaultRaw(`'open'`),
    answeredAt: p.datetime().nullable(),
    cancelledAt: p.datetime().nullable(),
    cancelledBy: p.uuid().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_review_supplement_requests_status',
      expression: `status IN ('open', 'answered', 'cancelled', 'superseded', 'overdue')`,
    },
    { name: 'chk_review_supplement_requests_no_positive', expression: 'request_no >= 1' },
    {
      name: 'chk_review_supplement_requests_instructions_not_blank',
      expression: `btrim(instructions) <> ''`,
    },
    // each conclusion carries its own facts and none of the other's; spelled
    // as full arms for the same reason the item void shape is
    {
      name: 'chk_review_supplement_requests_lifecycle_shape',
      expression: `(status = 'open' AND answered_at IS NULL AND cancelled_at IS NULL AND cancelled_by IS NULL) OR (status = 'answered' AND answered_at IS NOT NULL AND cancelled_at IS NULL AND cancelled_by IS NULL) OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND answered_at IS NULL) OR (status = 'superseded' AND cancelled_at IS NOT NULL AND cancelled_by IS NULL AND answered_at IS NULL) OR (status = 'overdue' AND due_at IS NOT NULL AND answered_at IS NULL AND cancelled_at IS NULL AND cancelled_by IS NULL)`,
    },
  ],
  indexes: [
    {
      name: 'uq_review_supplement_requests_tenant_id_id',
      expression:
        'create unique index uq_review_supplement_requests_tenant_id_id on review_supplement_requests (tenant_id, id)',
    },
    {
      name: 'uq_review_supplement_requests_tenant_instance_no',
      expression:
        'create unique index uq_review_supplement_requests_tenant_instance_no on review_supplement_requests (tenant_id, review_instance_id, request_no)',
    },
    // one open ask per round, held by the database: the round's own state
    // says whether it is waiting, and two waiting requests would leave
    // "answered which one" undefined. Spelled the way pg_get_indexdef
    // reports it back, like the open-entry index above
    {
      name: 'uq_review_supplement_requests_open',
      expression: `create unique index uq_review_supplement_requests_open on review_supplement_requests (review_instance_id) where ((status)::text = 'open'::text)`,
    },
    // the open asks with a deadline, by when it is, for the sweep that ends them
    {
      name: 'idx_review_supplement_requests_due',
      expression: `create index idx_review_supplement_requests_due on review_supplement_requests (due_at) where (((status)::text = 'open'::text) AND (due_at IS NOT NULL))`,
    },
  ],
})

/** the answer, whole: one response closes one request, exactly once */
export const ReviewSupplementResponse = defineEntity({
  name: 'ReviewSupplementResponse',
  tableName: 'review_supplement_responses',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('review_supplement_responses_tenant_id_tenants_id_fkey'),
    requestId: p.uuid(),
    /** answers keyed by requirement key; file answers cite attachment ids */
    payload: p.json<Record<string, unknown>>(),
    /** the entry's own subject; the server derives it, never the client */
    respondedBy: p.uuid(),
    createdAt: p.datetime().defaultRaw('now()'),
  },
  indexes: [
    {
      name: 'uq_review_supplement_responses_tenant_id_id',
      expression:
        'create unique index uq_review_supplement_responses_tenant_id_id on review_supplement_responses (tenant_id, id)',
    },
    {
      name: 'uq_review_supplement_responses_tenant_request',
      expression:
        'create unique index uq_review_supplement_responses_tenant_request on review_supplement_responses (tenant_id, request_id)',
    },
  ],
})

/**
 * Which attachments a supplement answer cites, as rows - the same reason
 * entry_revision_attachments exists: a real key into storage, a reverse path
 * for authorization, and a stable order.
 */
export const ReviewSupplementAttachment = defineEntity({
  name: 'ReviewSupplementAttachment',
  tableName: 'review_supplement_attachments',
  properties: {
    tenantId: tenantKeyOf('review_supplement_attachments_tenant_id_tenants_id_fkey'),
    responseId: p.uuid().primary(),
    attachmentId: p.uuid().primary(),
    position: p.integer(),
  },
  checks: [
    {
      name: 'chk_review_supplement_attachments_position_non_negative',
      expression: 'position >= 0',
    },
  ],
  indexes: [
    {
      name: 'uq_review_supplement_attachments_tenant_response_position',
      expression:
        'create unique index uq_review_supplement_attachments_tenant_response_position on review_supplement_attachments (tenant_id, response_id, position)',
    },
    // the reverse question: which supplement answers cite this attachment
    {
      name: 'idx_review_supplement_attachments_tenant_attachment',
      expression:
        'create index idx_review_supplement_attachments_tenant_attachment on review_supplement_attachments (tenant_id, attachment_id)',
    },
  ],
})
