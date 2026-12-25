import {
  BatchAccessDeny,
  BatchAccessRefusal,
  BatchAccessSource,
  BatchAccessSourcePermission,
} from './entities/access.ts'
import {
  AdministrativeEntryImport,
  AdministrativeEntryImportEvent,
  AdministrativeEntryImportRow,
  AdministrativeRecordOperation,
  AdministrativeRecordOperationEvent,
  AdministrativeRecordOperationRow,
} from './entities/administrative.ts'
import {
  AssessmentBatch,
  BatchConfigRevision,
  BatchLifecycleEvent,
  BatchManagementAnchor,
} from './entities/batch.ts'
import {
  Entry,
  EntryEvent,
  EntryRecognition,
  EntryRevision,
  EntryRevisionAttachment,
} from './entities/entry.ts'
import { CheckedFinding } from './entities/finding.ts'
import { BatchStateChange } from './entities/history.ts'
import { AssessmentItem, AssessmentItemRevision, ScoreGroup } from './entities/item.ts'
import {
  BatchPhase,
  PhaseEvent,
  PhaseItemScope,
  PhaseParticipantScope,
  PhaseTemplate,
} from './entities/phase.ts'
import {
  ReviewEvent,
  ReviewInstance,
  ReviewPanel,
  ReviewPanelAssignment,
  ReviewSupplementAttachment,
  ReviewSupplementRequest,
  ReviewSupplementResponse,
  ReviewVote,
} from './entities/review.ts'
import { BatchParticipant, BatchParticipantEvent, RosterImport } from './entities/roster.ts'

// Every table of this domain, for the migrator and for the queries. What a
// table is and why it looks as it does stands with it, in entities/.
//
// Constraint names are explicit throughout: postgres errors are translated to
// domain errors by constraint name, and the parity gates compare the schema
// these declarations build against the committed lineage object by object.

export const compositeForeignKeys = [
  `alter table assessment_batches add constraint fk_assessment_batches_current_phase
     foreign key (tenant_id, id, current_phase_id) references batch_phases (tenant_id, batch_id, id) on delete set null (current_phase_id)`,
  `alter table batch_state_changes add constraint fk_batch_state_changes_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table checked_findings add constraint fk_checked_findings_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table roster_imports add constraint fk_roster_imports_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table administrative_entry_imports add constraint fk_administrative_entry_imports_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  // the question is one of this round's, and the version frozen on the import
  // is one of that question's: the same two keys an entry revision carries
  `alter table administrative_entry_imports add constraint fk_administrative_entry_imports_item
     foreign key (tenant_id, batch_id, item_id) references assessment_items (tenant_id, batch_id, id) on delete cascade`,
  `alter table administrative_entry_imports add constraint fk_administrative_entry_imports_item_revision
     foreign key (tenant_id, item_id, item_revision_id) references assessment_item_revisions (tenant_id, item_id, id) on delete restrict`,
  // the workbook an import was read from is history, held the way an entry
  // revision holds its attachments
  `alter table administrative_entry_imports add constraint fk_administrative_entry_imports_source_attachment
     foreign key (tenant_id, source_attachment_id) references storage_attachments (tenant_id, id) on delete restrict`,
  `alter table administrative_entry_import_rows add constraint fk_administrative_entry_import_rows_import
     foreign key (tenant_id, import_id) references administrative_entry_imports (tenant_id, id) on delete cascade`,
  `alter table administrative_entry_import_rows add constraint fk_administrative_entry_import_rows_entry
     foreign key (tenant_id, entry_id, participant_id) references entries (tenant_id, id, participant_id) on delete cascade`,
  `alter table administrative_entry_import_events add constraint fk_administrative_entry_import_events_import
     foreign key (tenant_id, import_id) references administrative_entry_imports (tenant_id, id) on delete cascade`,
  `alter table administrative_record_operations add constraint fk_administrative_record_operations_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  // the question is one of this round's, and the version frozen on the act is
  // one of that question's: the same two keys an import carries
  `alter table administrative_record_operations add constraint fk_administrative_record_operations_item
     foreign key (tenant_id, batch_id, item_id) references assessment_items (tenant_id, batch_id, id) on delete cascade`,
  `alter table administrative_record_operations add constraint fk_administrative_record_operations_item_revision
     foreign key (tenant_id, item_id, item_revision_id) references assessment_item_revisions (tenant_id, item_id, id) on delete cascade`,
  `alter table administrative_record_operation_rows add constraint fk_administrative_record_operation_rows_operation
     foreign key (tenant_id, operation_id) references administrative_record_operations (tenant_id, id) on delete cascade`,
  `alter table administrative_record_operation_rows add constraint fk_administrative_record_operation_rows_entry
     foreign key (tenant_id, entry_id, participant_id) references entries (tenant_id, id, participant_id) on delete cascade`,
  `alter table administrative_record_operation_events add constraint fk_administrative_record_operation_events_operation
     foreign key (tenant_id, operation_id) references administrative_record_operations (tenant_id, id) on delete cascade`,
  `alter table batch_management_anchors add constraint fk_batch_management_anchors_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_management_anchors add constraint fk_batch_management_anchors_node
     foreign key (tenant_id, org_node_id) references org_nodes (tenant_id, id) on delete restrict`,
  `alter table batch_phases add constraint fk_batch_phases_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_access_sources add constraint fk_batch_access_sources_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_access_sources add constraint fk_batch_access_sources_subject
     foreign key (tenant_id, subject_id) references users (tenant_id, id) on delete cascade`,
  `alter table batch_access_source_permissions add constraint fk_batch_access_source_permissions_source
     foreign key (tenant_id, source_id) references batch_access_sources (tenant_id, id) on delete cascade`,
  `alter table batch_access_refusals add constraint fk_batch_access_refusals_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_access_refusals add constraint fk_batch_access_refusals_subject
     foreign key (tenant_id, subject_id) references users (tenant_id, id) on delete cascade`,
  `alter table batch_access_denies add constraint fk_batch_access_denies_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_access_denies add constraint fk_batch_access_denies_subject
     foreign key (tenant_id, subject_id) references users (tenant_id, id) on delete cascade`,
  `alter table batch_lifecycle_events add constraint fk_batch_lifecycle_events_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_participant_events add constraint fk_batch_participant_events_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_participant_events add constraint fk_batch_participant_events_participant
     foreign key (tenant_id, batch_id, participant_id) references batch_participants (tenant_id, batch_id, id) on delete cascade`,
  `alter table phase_events add constraint fk_phase_events_phase
     foreign key (tenant_id, phase_id) references batch_phases (tenant_id, id) on delete cascade`,
  `alter table phase_item_scopes add constraint fk_phase_item_scopes_phase
     foreign key (tenant_id, phase_id) references batch_phases (tenant_id, id) on delete cascade`,
  `alter table phase_item_scopes add constraint fk_phase_item_scopes_item
     foreign key (tenant_id, item_id) references assessment_items (tenant_id, id) on delete cascade`,
  `alter table phase_participant_scopes add constraint fk_phase_participant_scopes_phase
     foreign key (tenant_id, phase_id) references batch_phases (tenant_id, id) on delete cascade`,
  `alter table phase_participant_scopes add constraint fk_phase_participant_scopes_participant
     foreign key (tenant_id, participant_id) references batch_participants (tenant_id, id) on delete cascade`,
  `alter table batch_participants add constraint fk_batch_participants_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table batch_participants add constraint fk_batch_participants_user
     foreign key (tenant_id, user_id) references users (tenant_id, id) on delete restrict`,
  `alter table batch_participants add constraint fk_batch_participants_anchor_node
     foreign key (tenant_id, assessment_anchor_node_id) references org_nodes (tenant_id, id) on delete restrict`,
  `alter table batch_participants add constraint fk_batch_participants_user_type
     foreign key (tenant_id, user_type_id) references user_types (tenant_id, id) on delete restrict`,
  `alter table batch_config_revisions add constraint fk_batch_config_revisions_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  // --- items, entries, review ---
  //
  // The same-batch keys are the point of this block: wherever two batch-scoped
  // rows reference each other, the reference carries batch_id, so citing a row
  // from another round is a 23503 rather than a service-layer promise. The
  // "belongs to the same parent" keys (an entry's current revision, a round's
  // revision) work the same way one level down, carrying the parent id.
  `alter table score_groups add constraint fk_score_groups_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table score_groups add constraint fk_score_groups_parent
     foreign key (tenant_id, batch_id, parent_group_id) references score_groups (tenant_id, batch_id, id) on delete restrict`,
  `alter table assessment_items add constraint fk_assessment_items_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table assessment_items add constraint fk_assessment_items_score_group
     foreign key (tenant_id, batch_id, score_group_id) references score_groups (tenant_id, batch_id, id) on delete restrict`,
  `alter table assessment_items add constraint fk_assessment_items_current_revision
     foreign key (tenant_id, id, current_revision_id) references assessment_item_revisions (tenant_id, item_id, id) on delete set null (current_revision_id)`,
  `alter table assessment_item_revisions add constraint fk_assessment_item_revisions_item
     foreign key (tenant_id, item_id) references assessment_items (tenant_id, id) on delete cascade`,
  `alter table entries add constraint fk_entries_batch
     foreign key (tenant_id, batch_id) references assessment_batches (tenant_id, id) on delete cascade`,
  `alter table entries add constraint fk_entries_item
     foreign key (tenant_id, batch_id, item_id) references assessment_items (tenant_id, batch_id, id) on delete restrict`,
  `alter table entries add constraint fk_entries_participant
     foreign key (tenant_id, batch_id, participant_id) references batch_participants (tenant_id, batch_id, id) on delete restrict`,
  `alter table entries add constraint fk_entries_current_revision
     foreign key (tenant_id, id, current_revision_id) references entry_revisions (tenant_id, entry_id, id) on delete set null (current_revision_id)`,
  // a version handed in is history: nothing removes one short of the claim
  // itself going, which takes its versions with it
  `alter table entries add constraint fk_entries_last_submitted_revision
     foreign key (tenant_id, id, last_submitted_revision_id) references entry_revisions (tenant_id, entry_id, id) on delete restrict`,
  // A determination belongs to one entry, in one round, about one question -
  // and every one of those is held by a composite key rather than a bare
  // uuid, so no row can cite another entry's filing or another round's word.
  `alter table entry_recognitions add constraint fk_entry_recognitions_entry
    foreign key (tenant_id, batch_id, entry_id) references entries (tenant_id, batch_id, id) on delete cascade`,
  `alter table entry_recognitions add constraint fk_entry_recognitions_entry_revision
    foreign key (tenant_id, entry_id, entry_revision_id) references entry_revisions (tenant_id, entry_id, id) on delete cascade`,
  `alter table entry_recognitions add constraint fk_entry_recognitions_entry_item
    foreign key (tenant_id, entry_id, item_id) references entries (tenant_id, id, item_id) on delete cascade`,
  `alter table entry_recognitions add constraint fk_entry_recognitions_item_revision
    foreign key (tenant_id, item_id, item_revision_id) references assessment_item_revisions (tenant_id, item_id, id) on delete restrict`,
  // superseding is nulled rather than blocked: losing the link back is not
  // a reason to refuse deleting an older determination
  `alter table entry_recognitions add constraint fk_entry_recognitions_supersedes
    foreign key (tenant_id, entry_id, supersedes_id) references entry_recognitions (tenant_id, entry_id, id) on delete set null (supersedes_id)`,
  // The round and the word are pinned, not nulled. The shape check already
  // says a review determination names both, so nulling them would make the
  // delete fail on the check instead - two constraints asking for opposite
  // things. Provenance is what this row is for; a whole batch or tenant
  // going away still takes the chain with it through their own cascades.
  `alter table entry_recognitions add constraint fk_entry_recognitions_review_instance
    foreign key (tenant_id, entry_id, review_instance_id) references review_instances (tenant_id, entry_id, id) on delete restrict`,
  `alter table entry_recognitions add constraint fk_entry_recognitions_review_event
    foreign key (tenant_id, review_instance_id, review_event_id) references review_events (tenant_id, review_instance_id, id) on delete restrict`,
  // the pointer, held to this entry's own determinations
  `alter table entries add constraint fk_entries_current_recognition
    foreign key (tenant_id, id, current_recognition_id) references entry_recognitions (tenant_id, entry_id, id) on delete set null (current_recognition_id)`,
  `alter table review_instances add constraint fk_review_instances_appealed_recognition
    foreign key (tenant_id, entry_id, appealed_recognition_id) references entry_recognitions (tenant_id, entry_id, id) on delete restrict`,
  `alter table review_instances add constraint fk_review_instances_appealed_event
    foreign key (tenant_id, entry_id, appealed_event_id) references entry_events (tenant_id, entry_id, id) on delete restrict`,
  `alter table review_instances add constraint fk_review_instances_recognition_revision
    foreign key (tenant_id, recognition_revision_id) references assessment_item_revisions (tenant_id, id) on delete restrict`,
  `alter table entries add constraint fk_entries_current_review_instance
     foreign key (tenant_id, id, current_review_instance_id) references review_instances (tenant_id, entry_id, id) on delete set null (current_review_instance_id)`,
  `alter table entry_revisions add constraint fk_entry_revisions_entry
     foreign key (tenant_id, entry_id) references entries (tenant_id, id) on delete cascade`,
  // the item-binding pair: the first key holds "item_id is this entry's own
  // item", the second holds "item_revision_id is a revision of that item".
  // Together they refuse a revision decoding by another item's - or another
  // batch's - configuration, which neither plain key could say alone
  `alter table entry_revisions add constraint fk_entry_revisions_entry_item
     foreign key (tenant_id, entry_id, item_id) references entries (tenant_id, id, item_id) on delete cascade`,
  `alter table entry_revisions add constraint fk_entry_revisions_item_revision
     foreign key (tenant_id, item_id, item_revision_id) references assessment_item_revisions (tenant_id, item_id, id) on delete restrict`,
  `alter table entry_revision_attachments add constraint fk_entry_revision_attachments_revision
     foreign key (tenant_id, revision_id) references entry_revisions (tenant_id, id) on delete cascade`,
  // into storage: a revision that cites an attachment is what "bound" means,
  // and the row it cites cannot be deleted out from under it
  `alter table entry_revision_attachments add constraint fk_entry_revision_attachments_attachment
     foreign key (tenant_id, attachment_id) references storage_attachments (tenant_id, id) on delete restrict`,
  `alter table review_instances add constraint fk_review_instances_entry
     foreign key (tenant_id, entry_id) references entries (tenant_id, id) on delete cascade`,
  `alter table review_instances add constraint fk_review_instances_revision
     foreign key (tenant_id, entry_id, revision_id) references entry_revisions (tenant_id, entry_id, id) on delete cascade`,
  `alter table review_instances add constraint fk_review_instances_policy_revision
     foreign key (tenant_id, policy_revision_id) references assessment_item_revisions (tenant_id, id) on delete restrict`,
  `alter table review_instances add constraint fk_review_instances_supersedes
     foreign key (tenant_id, supersedes_instance_id) references review_instances (tenant_id, id) on delete set null (supersedes_instance_id)`,
  `alter table review_instances add constraint fk_review_instances_appealed
     foreign key (tenant_id, entry_id, appealed_instance_id) references review_instances (tenant_id, entry_id, id) on delete restrict`,
  `alter table review_events add constraint fk_review_events_instance
     foreign key (tenant_id, review_instance_id) references review_instances (tenant_id, id) on delete cascade`,
  `alter table review_panels add constraint fk_review_panels_instance
     foreign key (tenant_id, review_instance_id) references review_instances (tenant_id, id) on delete cascade`,
  `alter table review_panel_assignments add constraint fk_review_panel_assignments_panel
     foreign key (tenant_id, panel_id) references review_panels (tenant_id, id) on delete cascade`,
  `alter table review_votes add constraint fk_review_votes_panel
     foreign key (tenant_id, panel_id) references review_panels (tenant_id, id) on delete cascade`,
  `alter table review_votes add constraint fk_review_votes_assignment
     foreign key (tenant_id, assignment_id) references review_panel_assignments (tenant_id, id) on delete cascade`,
  `alter table review_supplement_requests add constraint fk_review_supplement_requests_instance
     foreign key (tenant_id, review_instance_id) references review_instances (tenant_id, id) on delete cascade`,
  `alter table review_supplement_responses add constraint fk_review_supplement_responses_request
     foreign key (tenant_id, request_id) references review_supplement_requests (tenant_id, id) on delete cascade`,
  `alter table review_supplement_attachments add constraint fk_review_supplement_attachments_response
     foreign key (tenant_id, response_id) references review_supplement_responses (tenant_id, id) on delete cascade`,
  // into storage, like the entry citation rows: a cited file cannot be
  // deleted out from under the answer that cites it
  `alter table review_supplement_attachments add constraint fk_review_supplement_attachments_attachment
     foreign key (tenant_id, attachment_id) references storage_attachments (tenant_id, id) on delete restrict`,
  `alter table entry_events add constraint fk_entry_events_entry
     foreign key (tenant_id, entry_id) references entries (tenant_id, id) on delete cascade`,
  `alter table entry_events add constraint fk_entry_events_cause_revision
     foreign key (tenant_id, cause_revision_id) references assessment_item_revisions (tenant_id, id) on delete set null (cause_revision_id)`,
]

export const entities = [
  AssessmentBatch,
  BatchManagementAnchor,
  BatchStateChange,
  CheckedFinding,
  RosterImport,
  AdministrativeEntryImport,
  AdministrativeEntryImportRow,
  AdministrativeEntryImportEvent,
  AdministrativeRecordOperation,
  AdministrativeRecordOperationRow,
  AdministrativeRecordOperationEvent,
  BatchPhase,
  PhaseEvent,
  BatchLifecycleEvent,
  BatchAccessSource,
  BatchAccessSourcePermission,
  BatchAccessDeny,
  BatchAccessRefusal,
  PhaseTemplate,
  PhaseItemScope,
  PhaseParticipantScope,
  BatchParticipant,
  BatchParticipantEvent,
  BatchConfigRevision,
  ScoreGroup,
  AssessmentItem,
  AssessmentItemRevision,
  Entry,
  EntryEvent,
  EntryRecognition,
  EntryRevision,
  EntryRevisionAttachment,
  ReviewInstance,
  ReviewEvent,
  ReviewPanel,
  ReviewPanelAssignment,
  ReviewVote,
  ReviewSupplementRequest,
  ReviewSupplementResponse,
  ReviewSupplementAttachment,
] as const
