-- rollout: maintenance
-- qualy-baseline: @qualy/plugin-org db/baseline/0001_ltree.sql 5246aa11cd897116
-- phase: pre-structure

-- org_nodes stores its position as an ltree path, so the type has to exist
-- before the table can be created. IF NOT EXISTS because a baseline fragment
-- states what must be true rather than what changed: it runs against a fresh
-- database and against one that already has the extension from the lineage
-- that predates this file.
CREATE EXTENSION IF NOT EXISTS ltree;

create table "administrative_entry_import_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "import_id" uuid not null, "kind" varchar(32) not null, "actor_id" uuid null, "reason" varchar(500) null, "affected_count" int4 not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_administrative_entry_import_events_import" on "administrative_entry_import_events" ("tenant_id", "import_id", "created_at" DESC);

create table "administrative_entry_import_rows" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "import_id" uuid not null, "source_row_no" int4 not null, "participant_id" uuid not null, "entry_id" uuid not null, "business_no_snapshot" varchar(100) null, "display_name_snapshot" varchar(255) null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_administrative_entry_import_rows_entry" on "administrative_entry_import_rows" ("tenant_id", "entry_id");

create unique index "uq_administrative_entry_import_rows_row" on "administrative_entry_import_rows" ("tenant_id", "import_id", "source_row_no");

create table "administrative_entry_imports" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_id" uuid not null, "item_revision_id" uuid not null, "source_attachment_id" uuid not null, "filename_snapshot" varchar(255) not null, "size_bytes" int8 not null, "content_hash_algorithm" varchar(32) null, "content_hash" varchar(128) null, "actor_id" uuid null, "default_basis" varchar(500) null, "imported_count" int4 not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_administrative_entry_imports_batch" on "administrative_entry_imports" ("tenant_id", "batch_id", "created_at" DESC, "id");

create unique index "uq_administrative_entry_imports_source" on "administrative_entry_imports" ("tenant_id", "source_attachment_id");

create unique index "uq_administrative_entry_imports_tenant_id_id" on "administrative_entry_imports" ("tenant_id", "id");

create table "administrative_record_operation_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "operation_id" uuid not null, "kind" varchar(32) not null, "actor_id" uuid null, "reason" varchar(500) null, "affected_count" int4 not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_administrative_record_operation_events_operation" on "administrative_record_operation_events" ("tenant_id", "operation_id", "created_at" DESC);

create table "administrative_record_operation_rows" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "operation_id" uuid not null, "participant_id" uuid not null, "entry_id" uuid not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_administrative_record_operation_rows_entry" on "administrative_record_operation_rows" ("tenant_id", "entry_id");

create unique index "uq_administrative_record_operation_rows_participant" on "administrative_record_operation_rows" ("tenant_id", "operation_id", "participant_id");

create table "administrative_record_operations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_id" uuid not null, "item_revision_id" uuid not null, "target_kind" varchar(16) not null, "target_spec" jsonb not null, "actor_id" uuid null, "recorded_count" int4 not null, "idempotency_key" uuid null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_administrative_record_operations_batch" on "administrative_record_operations" ("tenant_id", "batch_id", "created_at" DESC, "id");

create unique index "uq_administrative_record_operations_press" on "administrative_record_operations" ("tenant_id", "batch_id", "idempotency_key") where idempotency_key IS NOT NULL;

create unique index "uq_administrative_record_operations_tenant_id_id" on "administrative_record_operations" ("tenant_id", "id");

create table "assessment_batches" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "name" varchar(255) not null, "description_md" text null, "material_range" daterange not null, "timezone" varchar(63) not null default 'Asia/Shanghai', "status" varchar(16) not null default 'draft', "config_revision" int4 not null default 0, "score_groups_version" int4 not null default 1, "current_phase_id" uuid null, "review_reasons" jsonb not null default '{}', "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_assessment_batches_tenant_status" on "assessment_batches" ("tenant_id", "status");

create unique index "uq_assessment_batches_tenant_id_id" on "assessment_batches" ("tenant_id", "id");

create table "assessment_formula_draft_revisions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "function_id" uuid not null, "revision_no" int4 not null, "source_ts" text not null, "tests" jsonb not null, "source_sha256" varchar(64) not null, "saved_by" uuid not null, "saved_at" timestamptz(6) not null default now(), "origin" varchar(32) not null, "source_version_id" uuid null, "source_draft_revision_no" int4 null, "candidate_ref" varchar(128) null, "candidate_edited" bool null, primary key ("id"));

create unique index "uq_assessment_formula_draft_revisions_no" on "assessment_formula_draft_revisions" ("tenant_id", "function_id", "revision_no");

create table "assessment_formula_functions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "name" varchar(255) not null, "description" text null, "draft_source_ts" text not null, "draft_tests" jsonb not null, "draft_revision" int4 not null default 1, "details_revision" int4 not null default 1, "created_by" uuid not null, "created_at" timestamptz(6) not null default now(), "updated_by" uuid not null, "updated_at" timestamptz(6) not null default now(), "archived_at" timestamptz(6) null, "copied_from_version_id" uuid null, primary key ("id"));

create index "idx_assessment_formula_functions_tenant_author_updated" on "assessment_formula_functions" ("tenant_id", "created_by", "updated_at", "id");

create unique index "uq_assessment_formula_functions_tenant_id_id" on "assessment_formula_functions" ("tenant_id", "id");

create table "assessment_formula_share_scopes" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "version_id" uuid not null, "org_node_id" uuid not null, "shared_by" uuid not null, "shared_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_assessment_formula_share_scopes_node" on "assessment_formula_share_scopes" ("tenant_id", "org_node_id", "version_id");

create unique index "uq_assessment_formula_share_scopes" on "assessment_formula_share_scopes" ("tenant_id", "version_id", "org_node_id");

create table "assessment_formula_versions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "function_id" uuid not null, "version_no" int4 not null, "source_ts" text not null, "runtime_js" text not null, "input_schema" jsonb not null, "output_schema" jsonb not null, "source_sha256" varchar(64) not null, "runtime_sha256" varchar(64) not null, "contract_sha256" varchar(64) not null, "typescript_version" varchar(63) not null, "esbuild_version" varchar(63) not null, "formula_abi_version" int4 not null, "formula_runtime_sha256" varchar(64) not null, "quickjs_engine_version" varchar(63) not null, "value_schema_profile_version" int4 not null default 1, "regex_profile_version" int4 not null default 1, "sandbox_abi_version" int4 not null default 1, "source_policy_version" int4 not null default 1, "source_policy_parser_version" varchar(63) not null default 'unrecorded', "authoring_build_id" varchar(64) not null default 'unrecorded', "sandbox_runtime_build_id" varchar(64) not null default 'unrecorded', "publish_fingerprint" varchar(64) null, "tests" jsonb not null, "test_report" jsonb not null, "published_by" uuid not null, "published_at" timestamptz(6) not null default now(), "release_name" varchar(100) null, "release_notes" text null, "metadata_revision" int4 not null default 1, "metadata_updated_at" timestamptz(6) null, "metadata_updated_by" uuid null, primary key ("id"));

create index "idx_assessment_formula_versions_tenant_published" on "assessment_formula_versions" ("tenant_id", "published_at", "id");

create unique index "uq_assessment_formula_versions_fingerprint" on "assessment_formula_versions" ("tenant_id", "function_id", "publish_fingerprint");

create unique index "uq_assessment_formula_versions_release_name" on "assessment_formula_versions" ("tenant_id", "function_id", "release_name") where release_name IS NOT NULL;

create unique index "uq_assessment_formula_versions_tenant_function_no" on "assessment_formula_versions" ("tenant_id", "function_id", "version_no");

create unique index "uq_assessment_formula_versions_tenant_id_id" on "assessment_formula_versions" ("tenant_id", "id");

create table "assessment_item_revisions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "item_id" uuid not null, "revision_no" int4 not null, "entry_channels" jsonb not null, "form_config" jsonb not null, "scoring_config" jsonb not null, "scoring_plan" jsonb null, "review_policy" jsonb not null, "display_config" jsonb not null, "created_by" uuid not null, "reason" varchar(500) null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_assessment_item_revisions_tenant_id_id" on "assessment_item_revisions" ("tenant_id", "id");

create unique index "uq_assessment_item_revisions_tenant_item_id" on "assessment_item_revisions" ("tenant_id", "item_id", "id");

create unique index "uq_assessment_item_revisions_tenant_item_no" on "assessment_item_revisions" ("tenant_id", "item_id", "revision_no");

create table "assessment_items" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_type" varchar(63) not null, "title" varchar(255) not null, "current_revision_id" uuid null, "score_group_id" uuid not null, "max_entries" int4 null, "sort_order" int4 not null default 0, "status" varchar(16) not null default 'draft', "voided_at" timestamptz(6) null, "voided_by" uuid null, "void_reason" varchar(500) null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_assessment_items_tenant_batch_group" on "assessment_items" ("tenant_id", "batch_id", "score_group_id", "sort_order");

create unique index "uq_assessment_items_tenant_batch_id" on "assessment_items" ("tenant_id", "batch_id", "id");

create unique index "uq_assessment_items_tenant_id_id" on "assessment_items" ("tenant_id", "id");

create table "assist_adoptions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "candidate_id" uuid not null, "revision" int4 not null, "base_revision" int4 null, "idempotency_key" uuid not null, "item_id" uuid not null, "item_revision_id" uuid null, "submission_digest" varchar(64) null, "created_meta" jsonb null, "adopted_by_user_id" uuid not null, "adopted_at" timestamptz(6) not null, primary key ("id"));

create index "idx_assist_adoptions_item" on "assist_adoptions" ("tenant_id", "item_id");

create unique index "uq_assist_adoptions_candidate" on "assist_adoptions" ("candidate_id");

create unique index "uq_assist_adoptions_key" on "assist_adoptions" ("tenant_id", "idempotency_key");

create table "assist_candidate_revisions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "candidate_id" uuid not null, "revision" int4 not null, "proposal" jsonb not null, "score_group_id" uuid null, "policy_item_id" uuid null, "author" varchar(15) not null, "created_by_user_id" uuid null, "created_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_candidate_revisions_candidate_revision" on "assist_candidate_revisions" ("candidate_id", "revision");

create table "assist_candidates" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "run_id" uuid not null, "position" int4 not null, "created_at" timestamptz(6) not null, primary key ("id"));

CREATE INDEX idx_assist_candidates_run ON public.assist_candidates USING btree (run_id, "position");

create table "assist_formula_adoptions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "round_id" uuid not null, "function_id" uuid not null, "from_draft_revision" int4 not null, "draft_revision" int4 not null, "idempotency_key" uuid not null, "adopted_by_user_id" uuid not null, "adopted_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_formula_adoptions_key" on "assist_formula_adoptions" ("tenant_id", "idempotency_key");

create unique index "uq_assist_formula_adoptions_round" on "assist_formula_adoptions" ("round_id");

create table "assist_formula_proposals" ("run_id" uuid not null, "tenant_id" uuid not null, "proposal" jsonb not null, "created_at" timestamptz(6) not null, primary key ("run_id"));

create table "assist_formula_rounds" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "run_id" uuid not null, "generation" int4 not null, "source" text not null, "answer" jsonb not null, "verdict" jsonb null, "evaluation_error" varchar(63) null, "created_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_formula_rounds_run_generation" on "assist_formula_rounds" ("run_id", "generation");

create table "assist_inputs" ("run_id" uuid not null, "tenant_id" uuid not null, "kind" varchar(15) not null, "text" text null, "media_type" varchar(63) null, "bytes" bytea null, "digest" varchar(64) not null, "size" int4 not null, primary key ("run_id"));

create table "assist_run_steps" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "run_id" uuid not null, "seq" int4 not null, "code" varchar(31) not null, "at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_run_steps_run_seq" on "assist_run_steps" ("run_id", "seq");

create table "assist_runs" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid null, "function_id" uuid null, "base_draft_revision" int4 null, "conversation_id" uuid null, "purpose" varchar(63) not null, "prompt_version" varchar(31) not null, "status" varchar(15) not null default 'queued', "llm_generation" int4 not null, "created_by_user_id" uuid not null, "created_at" timestamptz(6) not null, "lease_owner" varchar(63) null, "lease_generation" int4 not null default 0, "lease_expires_at" timestamptz(6) null, "attempts" int4 not null default 0, "started_at" timestamptz(6) null, "finished_at" timestamptz(6) null, "error_code" varchar(63) null, "expires_at" timestamptz(6) null, primary key ("id"));

create index "idx_assist_runs_batch_created" on "assist_runs" ("tenant_id", "batch_id", "created_at" DESC, "id" DESC);

create index "idx_assist_runs_claimable" on "assist_runs" ("created_at") where (status)::text = ANY (ARRAY[('queued'::character varying)::text, ('running'::character varying)::text]);

create index "idx_assist_runs_conversation" on "assist_runs" ("tenant_id", "conversation_id", "created_at") where conversation_id IS NOT NULL;

create index "idx_assist_runs_expires" on "assist_runs" ("expires_at") where expires_at IS NOT NULL;

create index "idx_assist_runs_function_created" on "assist_runs" ("tenant_id", "function_id", "created_at" DESC, "id" DESC) where function_id IS NOT NULL;

create table "assistant_conversations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "owner_id" uuid not null, "title" text not null, "work_record" jsonb not null, "revision" int4 not null default 0, "last_active_at" timestamptz(6) not null default now(), "deleted_at" timestamptz(6) null, primary key ("id"));

create index "idx_assistant_history" on "assistant_conversations" ("tenant_id", "owner_id", "last_active_at" DESC, "id" DESC) where deleted_at IS NULL;

create index "idx_assistant_retention" on "assistant_conversations" ("last_active_at");

create unique index "uq_assistant_conversation" on "assistant_conversations" ("tenant_id", "id");

create table "assistant_messages" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "conversation_id" uuid not null, "turn_id" uuid not null, "sequence" int4 not null, "role" varchar(255) not null, "parts" jsonb not null, "artifact" jsonb null, "status" varchar(255) null, primary key ("id"));

create unique index "uq_assistant_sequence" on "assistant_messages" ("tenant_id", "conversation_id", "sequence");

create table "assistant_turns" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "conversation_id" uuid not null, "idempotency_key" uuid not null, "status" varchar(255) not null, "finished_at" timestamptz(6) null, "error_code" varchar(255) null, primary key ("id"));

create unique index "uq_assistant_active" on "assistant_turns" ("tenant_id", "conversation_id") where (status)::text = 'running'::text;

create unique index "uq_assistant_turn" on "assistant_turns" ("tenant_id", "conversation_id", "idempotency_key");

create unique index "uq_assistant_turn_id" on "assistant_turns" ("tenant_id", "conversation_id", "id");

create table "audit_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "occurred_at" timestamptz(6) not null default now(), "action_code" varchar(127) not null, "action_version" int2 not null, "actor_kind" varchar(16) not null, "actor_user_id" uuid null, "actor_label" varchar(255) null, "target_kind" varchar(127) null, "target_id" varchar(255) null, "target_label" varchar(255) null, "organization_id" uuid null, "outcome" varchar(16) not null, "reason_code" varchar(127) null, "details" jsonb not null, "source" varchar(16) not null, "request_id" uuid null, "trace_id" varchar(32) null, "session_id" uuid null, "client_ip" inet null, "user_agent" text null, primary key ("id"));

create index "idx_audit_events_tenant_action_time" on "audit_events" ("tenant_id", "action_code", "occurred_at" DESC);

create index "idx_audit_events_tenant_actor_time" on "audit_events" ("tenant_id", "actor_user_id", "occurred_at" DESC);

create index "idx_audit_events_tenant_target_time" on "audit_events" ("tenant_id", "target_kind", "target_id", "occurred_at" DESC);

create index "idx_audit_events_tenant_time" on "audit_events" ("tenant_id", "occurred_at", "id");

create table "auth_flows" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "auth_provider_id" uuid not null, "state_hash" char(64) not null, "purpose" varchar(15) not null, "user_id" uuid null, "session_id" uuid null, "return_path" varchar(2048) null, "payload_sealed" text null, "device" varchar(8) not null default 'personal', "expires_at" timestamptz(6) not null, "consumed_at" timestamptz(6) null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_auth_flows_expires" on "auth_flows" ("expires_at");

create index "idx_auth_flows_open_provider" on "auth_flows" ("tenant_id", "auth_provider_id") where consumed_at IS NULL;

create index "idx_auth_flows_open_user" on "auth_flows" ("tenant_id", "user_id") where consumed_at IS NULL;

alter table "auth_flows" add constraint "uq_auth_flows_state" unique ("state_hash");

create table "auth_provider_user_types" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "auth_provider_id" uuid not null, "user_type_id" uuid not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_auth_provider_user_types_tenant_type" on "auth_provider_user_types" ("tenant_id", "user_type_id");

create unique index "uq_auth_provider_user_types_row" on "auth_provider_user_types" ("tenant_id", "auth_provider_id", "user_type_id");

create table "auth_providers" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "code" varchar(63) not null, "type" varchar(32) not null, "name" varchar(100) not null, "config" jsonb not null default '{}', "is_system" bool not null default false, "enabled" bool not null default true, "deleted_at" timestamptz(6) null, "audience_mode" varchar(16) not null default 'unrestricted', "version" int4 not null default 1, "sort_order" int2 not null default 0, "prominence" varchar(16) not null default 'secondary', "recommended" bool not null default false, "icon" jsonb null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_auth_providers_tenant_code" on "auth_providers" ("tenant_id", "code") where deleted_at IS NULL;

create unique index "uq_auth_providers_tenant_id_id" on "auth_providers" ("tenant_id", "id");

create unique index "uq_auth_providers_tenant_recommended" on "auth_providers" ("tenant_id") where recommended AND (deleted_at IS NULL);

create unique index "uq_auth_providers_tenant_system_type" on "auth_providers" ("tenant_id", "type") where is_system AND (deleted_at IS NULL);

create table "auth_rate_limit_buckets" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "scope" varchar(63) not null, "key_hash" char(64) not null, "window_started_at" timestamptz(6) not null, "attempts" int4 not null, "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_auth_rate_limit_buckets_updated" on "auth_rate_limit_buckets" ("updated_at");

create unique index "uq_auth_rate_limit_buckets_key" on "auth_rate_limit_buckets" ("tenant_id", "scope", "key_hash");

create table "batch_access_denies" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "subject_id" uuid not null, "permission_code" varchar(127) not null, "reason" text null, "created_at" timestamptz(6) not null default now(), "created_by" uuid null, primary key ("id"));

create unique index "uq_batch_access_denies" on "batch_access_denies" ("tenant_id", "batch_id", "subject_id", "permission_code");

create table "batch_access_source_permissions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "source_id" uuid not null, "permission_code" varchar(127) not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_batch_access_source_permissions" on "batch_access_source_permissions" ("tenant_id", "source_id", "permission_code");

create table "batch_access_sources" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "role_assignment_id" uuid not null, "subject_id" uuid not null, "origin" varchar(16) not null, "accepted_at" timestamptz(6) not null default now(), "accepted_by" uuid null, primary key ("id"));

create index "idx_batch_access_sources_subject" on "batch_access_sources" ("tenant_id", "batch_id", "subject_id");

create unique index "uq_batch_access_sources_assignment" on "batch_access_sources" ("tenant_id", "batch_id", "role_assignment_id");

create unique index "uq_batch_access_sources_tenant_id_id" on "batch_access_sources" ("tenant_id", "id");

create table "batch_config_revisions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "revision" int4 not null, "actor_id" uuid null, "diff" jsonb not null, "reason" text null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_batch_config_revisions_tenant_batch_revision" on "batch_config_revisions" ("tenant_id", "batch_id", "revision");

create table "batch_lifecycle_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "kind" varchar(31) not null, "occurred_at" timestamptz(6) not null default now(), "actor_id" uuid null, "reason" text null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_batch_lifecycle_events_tenant_batch_occurred" on "batch_lifecycle_events" ("tenant_id", "batch_id", "occurred_at");

create table "batch_management_anchors" ("tenant_id" uuid not null, "batch_id" uuid not null, "org_node_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_batch_management_anchors" primary key ("tenant_id", "batch_id", "org_node_id"));

create table "batch_participant_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "participant_id" uuid not null, "kind" varchar(31) not null, "actor_id" uuid null, "reason" varchar(500) null, "details" jsonb not null default '{}', "occurred_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_batch_participant_events_participant" on "batch_participant_events" ("tenant_id", "participant_id", "occurred_at" DESC);

create table "batch_participants" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "user_id" uuid not null, "assessment_anchor_node_id" uuid not null, "anchor_path" ltree not null, "anchor_lineage" jsonb not null, "user_type_id" uuid not null, "reconciled_org_state_hash" varchar(64) null, "status" varchar(16) not null default 'active', "included_at" timestamptz(6) not null default now(), "included_by" uuid null, "excluded_at" timestamptz(6) null, "excluded_by" uuid null, "exclusion_reason" varchar(500) null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_batch_participants_anchor_path_gist" on "batch_participants" using gist ("anchor_path");

create index "idx_batch_participants_tenant_anchor" on "batch_participants" ("tenant_id", "assessment_anchor_node_id");

create index "idx_batch_participants_tenant_user" on "batch_participants" ("tenant_id", "user_id");

create index "idx_batch_participants_tenant_user_type" on "batch_participants" ("tenant_id", "user_type_id");

create unique index "uq_batch_participants_tenant_batch_id" on "batch_participants" ("tenant_id", "batch_id", "id");

create unique index "uq_batch_participants_tenant_batch_user" on "batch_participants" ("tenant_id", "batch_id", "user_id");

create unique index "uq_batch_participants_tenant_id_id" on "batch_participants" ("tenant_id", "id");

create table "batch_phases" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "ordinal" int4 not null, "phase_key" varchar(63) not null, "display_name" varchar(100) not null, "description" varchar(500) not null default '', "planned_entry_at" timestamptz(6) null, "entry_note" varchar(200) not null default '', "actual_entry_at" timestamptz(6) null, "permission_profile" jsonb not null default '[]', "source_template_id" uuid null, "source_template_version" int4 null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_batch_phases_tenant_batch_id" on "batch_phases" ("tenant_id", "batch_id", "id");

create unique index "uq_batch_phases_tenant_batch_ordinal" on "batch_phases" ("tenant_id", "batch_id", "ordinal");

create unique index "uq_batch_phases_tenant_id_id" on "batch_phases" ("tenant_id", "id");

create table "captcha_altcha_used_challenges" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "challenge_id" uuid not null, "expires_at" timestamptz(6) not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_captcha_altcha_used_challenges_expires_at" on "captcha_altcha_used_challenges" ("expires_at");

create unique index "uq_captcha_altcha_used_challenges_challenge" on "captcha_altcha_used_challenges" ("tenant_id", "challenge_id");

create table "directory_import_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "import_id" uuid not null, "kind" varchar(32) not null, "actor_id" uuid null, "reason" varchar(500) null, "affected_user_count" int4 not null default 0, "deleted_node_count" int4 not null default 0, "retained_node_count" int4 not null default 0, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_directory_import_events_import" on "directory_import_events" ("tenant_id", "import_id", "created_at" DESC);

create table "directory_import_nodes" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "import_id" uuid not null, "org_node_id" uuid null, "parent_node_id_snapshot" uuid null, "org_type_id_snapshot" uuid not null, "name_snapshot" varchar(255) not null, "path_snapshot" text not null, "depth_in_import" int4 not null, "disposition" varchar(16) not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_directory_import_nodes_import" on "directory_import_nodes" ("tenant_id", "import_id", "depth_in_import");

create table "directory_import_rows" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "import_id" uuid not null, "source_row_no" int4 not null, "user_id" uuid null, "business_no_snapshot" varchar(64) not null, "display_name_snapshot" varchar(255) not null, "primary_org_node_id_snapshot" uuid null, "primary_org_path_snapshot" text not null, "disposition" varchar(16) not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_directory_import_rows_import" on "directory_import_rows" ("tenant_id", "import_id", "source_row_no");

create index "idx_directory_import_rows_user" on "directory_import_rows" ("tenant_id", "user_id");

create table "directory_imports" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "source_attachment_id" uuid not null, "filename_snapshot" varchar(255) not null, "size_bytes" int8 not null, "content_hash_algorithm" varchar(32) null, "content_hash" varchar(128) null, "actor_id" uuid null, "sheet_name" varchar(255) not null, "header_row" int4 not null, "user_type_id" uuid not null, "anchor_node_id" uuid not null, "mapping_snapshot" jsonb not null, "chain_snapshot" jsonb not null, "source_row_count" int4 not null, "created_user_count" int4 not null, "existing_user_count" int4 not null, "created_node_count" int4 not null, "reused_node_count" int4 not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_directory_imports_tenant_time" on "directory_imports" ("tenant_id", "created_at" DESC, "id");

create unique index "uq_directory_imports_source" on "directory_imports" ("tenant_id", "source_attachment_id");

create table "entries" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_id" uuid not null, "participant_id" uuid not null, "current_revision_id" uuid null, "last_submitted_revision_id" uuid null, "current_review_instance_id" uuid null, "current_recognition_id" uuid null, "status" varchar(16) not null default 'draft', "source" varchar(16) not null, "participant_attention_revision" int4 not null default 0, "participant_seen_revision" int4 not null default 0, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_entries_tenant_batch_item_status" on "entries" ("tenant_id", "batch_id", "item_id", "status");

create index "idx_entries_tenant_batch_participant_item" on "entries" ("tenant_id", "batch_id", "participant_id", "item_id");

create unique index "uq_entries_tenant_batch_id" on "entries" ("tenant_id", "batch_id", "id");

create unique index "uq_entries_tenant_id_id" on "entries" ("tenant_id", "id");

create unique index "uq_entries_tenant_id_item" on "entries" ("tenant_id", "id", "item_id");

create unique index "uq_entries_tenant_id_participant" on "entries" ("tenant_id", "id", "participant_id");

create table "entry_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "entry_id" uuid not null, "kind" varchar(31) not null, "actor_id" uuid null, "reason" varchar(500) null, "cause_revision_id" uuid null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_entry_events_tenant_entry_created" on "entry_events" ("tenant_id", "entry_id", "created_at");

create unique index "uq_entry_events_tenant_entry_id" on "entry_events" ("tenant_id", "entry_id", "id");

create table "entry_recognitions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "entry_id" uuid not null, "entry_revision_id" uuid not null, "item_id" uuid not null, "item_revision_id" uuid not null, "values" jsonb not null, "source" varchar(16) not null, "review_instance_id" uuid null, "review_event_id" uuid null, "supersedes_id" uuid null, "created_by" uuid null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_entry_recognitions_tenant_entry_created" on "entry_recognitions" ("tenant_id", "entry_id", "created_at");

create unique index "uq_entry_recognitions_review_event" on "entry_recognitions" ("tenant_id", "review_event_id") where review_event_id IS NOT NULL;

create unique index "uq_entry_recognitions_supersedes" on "entry_recognitions" ("tenant_id", "supersedes_id") where supersedes_id IS NOT NULL;

create unique index "uq_entry_recognitions_tenant_entry_id" on "entry_recognitions" ("tenant_id", "entry_id", "id");

create unique index "uq_entry_recognitions_tenant_id_id" on "entry_recognitions" ("tenant_id", "id");

create table "entry_revision_attachments" ("tenant_id" uuid not null, "revision_id" uuid not null, "attachment_id" uuid not null, "position" int4 not null, constraint "pk_entry_revision_attachments" primary key ("tenant_id", "revision_id", "attachment_id"));

create index "idx_entry_revision_attachments_tenant_attachment" on "entry_revision_attachments" ("tenant_id", "attachment_id");

CREATE UNIQUE INDEX uq_entry_revision_attachments_tenant_revision_position ON public.entry_revision_attachments USING btree (tenant_id, revision_id, "position");

create table "entry_revisions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "entry_id" uuid not null, "item_id" uuid not null, "item_revision_id" uuid not null, "revision_no" int4 not null, "payload" jsonb not null, "actor_id" uuid not null, "subject_id" uuid not null, "source" varchar(16) not null, "note" varchar(500) null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_entry_revisions_tenant_entry_id" on "entry_revisions" ("tenant_id", "entry_id", "id");

create unique index "uq_entry_revisions_tenant_entry_no" on "entry_revisions" ("tenant_id", "entry_id", "revision_no");

create unique index "uq_entry_revisions_tenant_id_id" on "entry_revisions" ("tenant_id", "id");

create table "llm_calls" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "purpose" varchar(63) not null, "data_class" varchar(31) not null, "profile" varchar(63) not null, "run_ref" varchar(127) null, "status" varchar(31) not null default 'reserved', "reserved_cost_micros" int8 not null, "cost_micros" int8 null, "usage_known" bool not null default false, "input_tokens" int4 null, "cached_input_tokens" int4 null, "output_tokens" int4 null, "reasoning_tokens" int4 null, "error_code" varchar(63) null, "latency_ms" int4 null, "created_at" timestamptz(6) not null default now(), "settled_at" timestamptz(6) null, primary key ("id"));

create index "idx_llm_calls_reserved" on "llm_calls" ("created_at") where (status)::text = 'reserved'::text;

create index "idx_llm_calls_run" on "llm_calls" ("tenant_id", "run_ref") where run_ref IS NOT NULL;

create index "idx_llm_calls_settled" on "llm_calls" ("settled_at") where (status)::text <> 'reserved'::text;

create index "idx_llm_calls_tenant_created" on "llm_calls" ("tenant_id", "created_at");

create table "llm_changes" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "operation_id" uuid not null, "sequence" int4 not null, "kind" varchar(255) not null, "actor_id" uuid not null, "occurred_at" timestamptz(6) not null, "capabilities" jsonb not null, "fields" jsonb not null, "snapshot" jsonb null, "references" jsonb not null, primary key ("id"));

create unique index "idx_llm_changes_history" on "llm_changes" ("tenant_id", "occurred_at" DESC, "operation_id" DESC, "sequence");

create table "llm_feature_confirmations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "feature" varchar(63) not null, "kind" varchar(255) not null, "locale" varchar(255) not null, "body" text not null, "body_digest" varchar(64) not null, "disclosure" jsonb not null, "conditions" jsonb not null, "confirmed_by" uuid not null, "confirmed_at" timestamptz(6) not null, "ended_at" timestamptz(6) null, "end_reason" varchar(255) null, primary key ("id"));

create table "llm_features" ("tenant_id" uuid not null, "feature" varchar(63) not null, "enabled" bool not null, "conditions" jsonb not null, "confirmation_id" uuid null, "details" jsonb null, "changed_at" timestamptz(6) not null, "changed_by" uuid not null, constraint "pk_llm_features" primary key ("tenant_id", "feature"));

create table "llm_tenant_confirmations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "kind" varchar(15) not null, "generation" int4 not null, "terms_version" varchar(31) not null, "locale" varchar(15) not null, "body" text not null, "body_digest" varchar(64) not null, "scope_digest" varchar(64) not null, "disclosure" jsonb not null, "confirmed_by_user_id" uuid not null, "confirmed_at" timestamptz(6) not null, "ended_at" timestamptz(6) null, "end_reason" varchar(15) null, primary key ("id"));

create index "idx_llm_tenant_confirmations_tenant_confirmed" on "llm_tenant_confirmations" ("tenant_id", "confirmed_at" DESC, "id" DESC);

create unique index "uq_llm_tenant_confirmations_open" on "llm_tenant_confirmations" ("tenant_id") where ended_at IS NULL;

create table "llm_tenant_switches" ("tenant_id" uuid not null, "enabled" bool not null, "generation" int4 not null default 0, "terms_version" varchar(31) null, "scope_digest" varchar(64) null, "confirmation_id" uuid null, "changed_at" timestamptz(6) not null default now(), "changed_by_user_id" uuid null, primary key ("tenant_id"));

create table "llm_user_notices" ("tenant_id" uuid not null, "feature" varchar(63) not null, "user_id" uuid not null, "conditions" jsonb not null, "seen_at" timestamptz(6) not null, constraint "pk_llm_user_notices" primary key ("tenant_id", "feature", "user_id"));

create table "org_nodes" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "parent_id" uuid null, "org_type_id" uuid not null, "name" varchar(255) not null, "path" ltree not null, "depth" int2 not null default 0, "sort_order" int2 not null default 0, "deleted_at" timestamptz(6) null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_org_nodes_parent_sort" on "org_nodes" ("tenant_id", "parent_id", "sort_order", "name");

create index "idx_org_nodes_path_gist" on "org_nodes" using gist ("path");

create index "idx_org_nodes_tenant_type" on "org_nodes" ("tenant_id", "org_type_id");

create unique index "uq_org_nodes_tenant_id_id" on "org_nodes" ("tenant_id", "id");

create unique index "uq_org_nodes_tenant_parent_name" on "org_nodes" ("tenant_id", "parent_id", "name") where (parent_id IS NOT NULL) AND (deleted_at IS NULL);

create unique index "uq_org_nodes_tenant_path" on "org_nodes" ("tenant_id", "path");

create unique index "uq_org_nodes_tenant_root_name" on "org_nodes" ("tenant_id", "name") where parent_id IS NULL;

create unique index "uq_org_nodes_tenant_single_root" on "org_nodes" ("tenant_id") where parent_id IS NULL;

create table "org_type_rules" ("tenant_id" uuid not null, "parent_type_id" uuid not null, "child_type_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_org_type_rules" primary key ("tenant_id", "parent_type_id", "child_type_id"));

create index "idx_org_type_rules_tenant_child" on "org_type_rules" ("tenant_id", "child_type_id");

create table "org_types" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "name" varchar(100) not null, "sort_order" int2 not null default 0, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_org_types_tenant_id_id" on "org_types" ("tenant_id", "id");

create unique index "uq_org_types_tenant_name" on "org_types" ("tenant_id", "name");

create table "permissions" ("id" uuid not null default uuidv7(), "code" varchar(127) not null, "plugin" varchar(127) not null, "name" varchar(100) not null, "description" varchar(500) null, "group_key" varchar(63) null, "target_kind" varchar(16) not null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_permissions_code" on "permissions" ("code");

create table "phase_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "phase_id" uuid not null, "kind" varchar(31) not null, "planned_at" timestamptz(6) null, "actual_at" timestamptz(6) null, "processed_at" timestamptz(6) null, "actor_id" uuid null, "reason" text null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_phase_events_tenant_phase_created" on "phase_events" ("tenant_id", "phase_id", "created_at");

create table "phase_item_scopes" ("tenant_id" uuid not null, "phase_id" uuid not null, "item_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_phase_item_scopes" primary key ("tenant_id", "phase_id", "item_id"));

create table "phase_participant_scopes" ("tenant_id" uuid not null, "phase_id" uuid not null, "participant_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_phase_participant_scopes" primary key ("tenant_id", "phase_id", "participant_id"));

create index "idx_phase_participant_scopes_tenant_participant" on "phase_participant_scopes" ("tenant_id", "participant_id");

create table "phase_templates" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "name" varchar(100) not null, "kind" varchar(16) not null default 'timeline', "version" int4 not null default 1, "phases" jsonb not null default '[]', "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_phase_templates_tenant_name" on "phase_templates" ("tenant_id", "name");

create table "review_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "review_instance_id" uuid not null, "kind" varchar(31) not null, "route" varchar(16) null, "stage_id" varchar(63) null, "actor_id" uuid null, "reason" varchar(100) null, "comment" text null, "suggested_payload" jsonb null, "recognition_payload" jsonb null, "recognition_reason" text null, "recognition_hash" varchar(64) null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_review_events_tenant_instance_created" on "review_events" ("tenant_id", "review_instance_id", "created_at");

create unique index "uq_review_events_tenant_instance_id" on "review_events" ("tenant_id", "review_instance_id", "id");

create table "review_instances" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "entry_id" uuid not null, "revision_id" uuid not null, "round_no" int4 not null, "origin" varchar(16) not null, "initiator" varchar(16) not null, "policy_revision_id" uuid not null, "recognition_revision_id" uuid not null, "supersedes_instance_id" uuid null, "appealed_instance_id" uuid null, "appealed_recognition_id" uuid null, "appealed_event_id" uuid null, "effective_chain" jsonb not null, "current_route" varchar(16) not null default 'normal', "current_stage_id" varchar(63) not null, "state" varchar(31) not null default 'active', "blocked_reason" varchar(31) null, "outcome" varchar(31) null, "current_role_ids" uuid[] not null, "current_node_id" uuid null, "current_node_path" ltree null, "created_at" timestamptz(6) not null default now(), "completed_at" timestamptz(6) null, primary key ("id"));

create index "idx_review_instances_inbox" on "review_instances" ("tenant_id", "state", "current_node_id");

create unique index "uq_review_instances_appeal_of_event" on "review_instances" ("tenant_id", "appealed_event_id") where ((origin)::text = 'appeal'::text) AND ((state)::text = 'completed'::text) AND ((outcome)::text = ANY (ARRAY[('approved'::character varying)::text, ('rejected'::character varying)::text]));

create unique index "uq_review_instances_appeal_of_instance" on "review_instances" ("tenant_id", "appealed_instance_id") where ((origin)::text = 'appeal'::text) AND ((state)::text = 'completed'::text) AND ((outcome)::text = ANY (ARRAY[('approved'::character varying)::text, ('rejected'::character varying)::text]));

create unique index "uq_review_instances_appeal_of_recognition" on "review_instances" ("tenant_id", "appealed_recognition_id") where ((origin)::text = 'appeal'::text) AND ((state)::text = 'completed'::text) AND ((outcome)::text = ANY (ARRAY[('approved'::character varying)::text, ('rejected'::character varying)::text]));

create unique index "uq_review_instances_open_entry" on "review_instances" ("entry_id") where (state)::text = ANY (ARRAY[('active'::character varying)::text, ('blocked'::character varying)::text, ('awaiting_supplement'::character varying)::text]);

create unique index "uq_review_instances_tenant_entry_id" on "review_instances" ("tenant_id", "entry_id", "id");

create unique index "uq_review_instances_tenant_entry_round" on "review_instances" ("tenant_id", "entry_id", "round_no");

create unique index "uq_review_instances_tenant_id_id" on "review_instances" ("tenant_id", "id");

create table "review_panel_assignments" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "panel_id" uuid not null, "seat_no" int4 not null, "user_id" uuid not null, "assigned_at" timestamptz(6) not null default now(), "ended_at" timestamptz(6) null, "ended_reason" varchar(31) null, primary key ("id"));

create index "idx_review_panel_assignments_tenant_panel" on "review_panel_assignments" ("tenant_id", "panel_id");

create unique index "uq_review_panel_assignments_live_seat" on "review_panel_assignments" ("panel_id", "seat_no") where ended_at IS NULL;

create unique index "uq_review_panel_assignments_live_user" on "review_panel_assignments" ("panel_id", "user_id") where ended_at IS NULL;

create unique index "uq_review_panel_assignments_tenant_id_id" on "review_panel_assignments" ("tenant_id", "id");

create table "review_panels" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "review_instance_id" uuid not null, "route" varchar(16) not null, "stage_id" varchar(63) not null, "seat_count" int4 not null, "state" varchar(16) not null default 'open', "resolution" varchar(16) null, "recognition_payload" jsonb null, "recognition_hash" varchar(64) null, "recognition_reason" text null, "recognition_locked_at" timestamptz(6) null, "created_at" timestamptz(6) not null default now(), "closed_at" timestamptz(6) null, primary key ("id"));

create index "idx_review_panels_tenant_instance" on "review_panels" ("tenant_id", "review_instance_id");

create unique index "uq_review_panels_open_instance" on "review_panels" ("review_instance_id") where (state)::text = 'open'::text;

create unique index "uq_review_panels_tenant_id_id" on "review_panels" ("tenant_id", "id");

create table "review_supplement_attachments" ("tenant_id" uuid not null, "response_id" uuid not null, "attachment_id" uuid not null, "position" int4 not null, constraint "pk_review_supplement_attachments" primary key ("tenant_id", "response_id", "attachment_id"));

create index "idx_review_supplement_attachments_tenant_attachment" on "review_supplement_attachments" ("tenant_id", "attachment_id");

CREATE UNIQUE INDEX uq_review_supplement_attachments_tenant_response_position ON public.review_supplement_attachments USING btree (tenant_id, response_id, "position");

create table "review_supplement_requests" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "review_instance_id" uuid not null, "request_no" int4 not null, "requested_by" uuid not null, "instructions" text not null, "requirements" jsonb not null, "status" varchar(16) not null default 'open', "answered_at" timestamptz(6) null, "cancelled_at" timestamptz(6) null, "cancelled_by" uuid null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_review_supplement_requests_open" on "review_supplement_requests" ("review_instance_id") where (status)::text = 'open'::text;

create unique index "uq_review_supplement_requests_tenant_id_id" on "review_supplement_requests" ("tenant_id", "id");

create unique index "uq_review_supplement_requests_tenant_instance_no" on "review_supplement_requests" ("tenant_id", "review_instance_id", "request_no");

create table "review_supplement_responses" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "request_id" uuid not null, "payload" jsonb not null, "responded_by" uuid not null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_review_supplement_responses_tenant_id_id" on "review_supplement_responses" ("tenant_id", "id");

create unique index "uq_review_supplement_responses_tenant_request" on "review_supplement_responses" ("tenant_id", "request_id");

create table "review_votes" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "panel_id" uuid not null, "assignment_id" uuid not null, "voter_user_id" uuid not null, "decision" varchar(16) not null, "recognition_hash" varchar(64) null, "reason" varchar(100) null, "comment" text null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_review_votes_tenant_panel" on "review_votes" ("tenant_id", "panel_id");

create unique index "uq_review_votes_assignment" on "review_votes" ("assignment_id");

create table "role_allowed_org_types" ("tenant_id" uuid not null, "role_id" uuid not null, "org_type_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_role_allowed_org_types" primary key ("tenant_id", "role_id", "org_type_id"));

create table "role_allowed_user_types" ("tenant_id" uuid not null, "role_id" uuid not null, "user_type_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_role_allowed_user_types" primary key ("tenant_id", "role_id", "user_type_id"));

create table "role_grant_rules" ("tenant_id" uuid not null, "granter_role_id" uuid not null, "target_role_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_role_grant_rules" primary key ("tenant_id", "granter_role_id", "target_role_id"));

create index "idx_role_grant_rules_tenant_target" on "role_grant_rules" ("tenant_id", "target_role_id");

create table "role_grants" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "user_id" uuid not null, "role_id" uuid not null, "org_node_id" uuid null, "coverage" varchar(16) null, "resource_namespace" varchar(63) null, "resource_type" varchar(63) null, "resource_id" uuid null, "valid_from" timestamptz(6) null, "valid_until" timestamptz(6) null, "revoked_at" timestamptz(6) null, "revoked_by" uuid null, "created_by" uuid null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_role_grants_resource" on "role_grants" ("tenant_id", "resource_namespace", "resource_type", "resource_id") where resource_id IS NOT NULL;

create index "idx_role_grants_tenant_node" on "role_grants" ("tenant_id", "org_node_id");

create index "idx_role_grants_tenant_role" on "role_grants" ("tenant_id", "role_id");

create index "idx_role_grants_tenant_user" on "role_grants" ("tenant_id", "user_id");

CREATE UNIQUE INDEX uq_role_grants_anchored ON public.role_grants USING btree (tenant_id, user_id, role_id, org_node_id, coverage, COALESCE(resource_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE ((org_node_id IS NOT NULL) AND (revoked_at IS NULL));

CREATE UNIQUE INDEX uq_role_grants_tenant_wide ON public.role_grants USING btree (tenant_id, user_id, role_id, COALESCE(resource_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE ((org_node_id IS NULL) AND (revoked_at IS NULL));

create table "role_permissions" ("tenant_id" uuid not null, "role_id" uuid not null, "permission_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_role_permissions" primary key ("tenant_id", "role_id", "permission_id"));

create index "idx_role_permissions_tenant_role" on "role_permissions" ("tenant_id", "role_id");

create table "roles" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "code" varchar(63) not null, "name" varchar(100) not null, "description" varchar(500) null, "kind" varchar(16) not null, "status" varchar(16) not null default 'draft', "permission_mode" varchar(16) not null default 'explicit', "eligibility_mode" varchar(16) not null default 'allow-list', "anchor_mode" varchar(16) null, "system_key" varchar(63) null, "assignable" bool not null default true, "version" int4 not null default 1, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_roles_tenant_code" on "roles" ("tenant_id", "code");

create unique index "uq_roles_tenant_id_id" on "roles" ("tenant_id", "id");

create unique index "uq_roles_tenant_name" on "roles" ("tenant_id", "name");

create unique index "uq_roles_tenant_system_key" on "roles" ("tenant_id", "system_key") where system_key IS NOT NULL;

create table "roster_imports" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "org_node_ids" jsonb not null, "user_type_ids" jsonb not null, "imported_count" int4 not null, "actor_id" uuid null, "occurred_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_roster_imports_batch" on "roster_imports" ("tenant_id", "batch_id", "occurred_at" DESC);

create table "score_groups" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "parent_group_id" uuid null, "name" varchar(255) not null, "cap" numeric(12,4) null, "floor" numeric(12,4) null, "sort_order" int4 not null default 0, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_score_groups_tenant_batch_sort" on "score_groups" ("tenant_id", "batch_id", "sort_order");

create unique index "uq_score_groups_tenant_batch_id" on "score_groups" ("tenant_id", "batch_id", "id");

create unique index "uq_score_groups_tenant_id_id" on "score_groups" ("tenant_id", "id");

create table "secrets" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "owner_kind" varchar(63) not null, "owner_id" uuid not null, "key" varchar(127) not null, "ciphertext" bytea not null, "nonce" bytea not null, "auth_tag" bytea not null, "key_version" int2 not null default 1, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_secrets_owner_key" on "secrets" ("tenant_id", "owner_kind", "owner_id", "key");

create table "session_auth_grants" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "session_id" uuid not null, "auth_provider_id" uuid not null, "kind" varchar(63) not null, "state_sealed" text not null, "expires_at" timestamptz(6) null, "version" int4 not null default 1, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_session_auth_grants_provider" on "session_auth_grants" ("tenant_id", "auth_provider_id");

create unique index "uq_session_auth_grants_kind" on "session_auth_grants" ("tenant_id", "session_id", "auth_provider_id", "kind");

create table "sessions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "user_id" uuid not null, "auth_provider_id" uuid not null, "auth_binding_id" uuid null, "token_hash" char(64) not null, "expires_at" timestamptz(6) not null, "last_used_at" timestamptz(6) null, "login_ip" inet null, "user_agent" text null, "device" varchar(8) not null default 'personal', "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_sessions_tenant_provider" on "sessions" ("tenant_id", "auth_provider_id");

create index "idx_sessions_tenant_user_expires" on "sessions" ("tenant_id", "user_id", "expires_at");

alter table "sessions" add constraint "sessions_token_hash_key" unique ("token_hash");

create unique index "uq_sessions_tenant_id_id" on "sessions" ("tenant_id", "id");

create table "sign_in_events" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "occurred_at" timestamptz(6) not null default now(), "provider_id" uuid not null, "provider_type" varchar(32) not null, "provider_code" varchar(63) not null, "user_id" uuid null, "binding_id" uuid null, "outcome" varchar(16) not null, "reason_code" varchar(63) null, "session_id" uuid null, "request_id" uuid null, "trace_id" varchar(32) null, "client_ip" inet null, "user_agent" text null, primary key ("id"));

create index "idx_sign_in_events_provider_success" on "sign_in_events" ("tenant_id", "provider_id") where (outcome)::text = 'success'::text;

create index "idx_sign_in_events_tenant_ip_time" on "sign_in_events" ("tenant_id", "client_ip", "occurred_at");

create index "idx_sign_in_events_tenant_time" on "sign_in_events" ("tenant_id", "occurred_at");

create index "idx_sign_in_events_tenant_user_time" on "sign_in_events" ("tenant_id", "user_id", "occurred_at");

create table "storage_attachments" ("id" uuid not null, "tenant_id" uuid not null, "owner_user_id" uuid not null, "backend" varchar(31) not null, "filename" varchar(255) not null, "declared_mime" varchar(127) not null, "size" int8 not null, "integrity_algorithm" varchar(31) not null, "integrity_value" varchar(127) not null, "etag" varchar(127) null, "storage_key" varchar(255) not null, "storage_version" varchar(255) null, "status" varchar(31) not null default 'staged', "bound_at" timestamptz(6) null, "created_at" timestamptz(6) not null default now(), "cleanup_claimed_at" timestamptz(6) null, primary key ("id"));

create index "idx_storage_attachments_owner" on "storage_attachments" ("tenant_id", "owner_user_id", "status");

create index "idx_storage_attachments_sweep" on "storage_attachments" ("status", "created_at");

create unique index "uq_storage_attachments_object" on "storage_attachments" ("backend", "storage_key");

create unique index "uq_storage_attachments_tenant_id_id" on "storage_attachments" ("tenant_id", "id");

create table "storage_upload_reservations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "owner_user_id" uuid not null, "attachment_id" uuid not null, "backend" varchar(31) not null, "storage_key" varchar(255) not null, "filename" varchar(255) not null, "declared_mime" varchar(127) not null, "reserved_bytes" int8 not null, "status" varchar(31) not null default 'issued', "grant_expires_at" timestamptz(6) not null, "cleanup_after" timestamptz(6) not null, "created_at" timestamptz(6) not null default now(), "completed_at" timestamptz(6) null, "expired_at" timestamptz(6) null, "failed_at" timestamptz(6) null, "cleanup_claimed_at" timestamptz(6) null, primary key ("id"));

create index "idx_storage_upload_reservations_owner" on "storage_upload_reservations" ("tenant_id", "owner_user_id", "created_at" DESC);

create index "idx_storage_upload_reservations_sweep" on "storage_upload_reservations" ("status", "cleanup_after");

create unique index "uq_storage_upload_reservations_attachment" on "storage_upload_reservations" ("attachment_id");

create unique index "uq_storage_upload_reservations_object" on "storage_upload_reservations" ("backend", "storage_key");

create table "tenant_setting_values" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "setting_id" varchar(191) not null, "value" jsonb not null, "version" int4 not null default 1, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_tenant_setting_values_tenant_setting" on "tenant_setting_values" ("tenant_id", "setting_id");

create table "tenants" ("id" uuid not null default uuidv7(), "slug" varchar(63) not null, "name" varchar(255) not null, "logo_url" varchar(2048) null, "enabled" bool not null default true, "expires_at" timestamptz(6) null, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

alter table "tenants" add constraint "tenants_slug_key" unique ("slug");

create table "user_auth_bindings" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "user_id" uuid not null, "auth_provider_id" uuid not null, "subject" varchar(255) null, "display_label" varchar(255) null, "credential_hash" text null, "bound_at" timestamptz(6) not null default now(), "last_used_at" timestamptz(6) null, "revoked_at" timestamptz(6) null, "revoked_by" uuid null, primary key ("id"));

create unique index "uq_user_auth_bindings_subject" on "user_auth_bindings" ("tenant_id", "auth_provider_id", "subject") where (revoked_at IS NULL) AND (subject IS NOT NULL);

create unique index "uq_user_auth_bindings_tenant_id_id" on "user_auth_bindings" ("tenant_id", "id");

create unique index "uq_user_auth_bindings_user_provider" on "user_auth_bindings" ("tenant_id", "user_id", "auth_provider_id") where revoked_at IS NULL;

create table "user_email_challenges" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "user_id" uuid not null, "purpose" varchar(15) not null, "target_email" varchar(320) null, "token_hash" char(64) not null, "expires_at" timestamptz(6) not null, "consumed_at" timestamptz(6) null, "created_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_user_email_challenges_expires" on "user_email_challenges" ("expires_at");

create index "idx_user_email_challenges_open_user" on "user_email_challenges" ("tenant_id", "user_id", "purpose") where consumed_at IS NULL;

alter table "user_email_challenges" add constraint "uq_user_email_challenges_token" unique ("token_hash");

create table "user_type_allowed_org_types" ("tenant_id" uuid not null, "user_type_id" uuid not null, "org_type_id" uuid not null, "created_at" timestamptz(6) not null default now(), constraint "pk_user_type_allowed_org_types" primary key ("tenant_id", "user_type_id", "org_type_id"));

create index "idx_user_type_allowed_org_types_tenant_type" on "user_type_allowed_org_types" ("tenant_id", "user_type_id");

create table "user_types" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "code" varchar(63) not null, "name" varchar(100) not null, "description" varchar(500) null, "enabled" bool not null default true, "is_system" bool not null default false, "placement_mode" varchar(16) not null, "version" int4 not null default 1, "sort_order" int2 not null default 0, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_user_types_tenant_code" on "user_types" ("tenant_id", "code");

create unique index "uq_user_types_tenant_id_id" on "user_types" ("tenant_id", "id");

create unique index "uq_user_types_tenant_name" on "user_types" ("tenant_id", "name");

create table "users" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "business_no" varchar(64) null, "email" varchar(254) null, "email_verified_at" timestamptz(6) null, "display_name" varchar(100) not null, "preferred_locale" varchar(16) null, "user_type_id" uuid null, "primary_org_node_id" uuid null, "enabled" bool not null default true, "deleted_at" timestamptz(6) null, "version" int4 not null default 1, "created_at" timestamptz(6) not null default now(), "updated_at" timestamptz(6) not null default now(), primary key ("id"));

create index "idx_users_tenant_org_node_name" on "users" ("tenant_id", "primary_org_node_id", "display_name");

create index "idx_users_tenant_user_type" on "users" ("tenant_id", "user_type_id");

create unique index "uq_users_tenant_business_no" on "users" ("tenant_id", "business_no") where (deleted_at IS NULL) AND (business_no IS NOT NULL);

create unique index "uq_users_tenant_email_live" on "users" ("tenant_id", "email") where (deleted_at IS NULL) AND (email IS NOT NULL);

create unique index "uq_users_tenant_id_id" on "users" ("tenant_id", "id");

alter table "administrative_entry_import_events" add constraint "administrative_entry_import_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "administrative_entry_import_events" add constraint "fk_administrative_entry_import_events_import" foreign key ("tenant_id", "import_id") references "administrative_entry_imports" ("tenant_id", "id") on update no action on delete cascade;

alter table "administrative_entry_import_rows" add constraint "administrative_entry_import_rows_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "administrative_entry_import_rows" add constraint "fk_administrative_entry_import_rows_entry" foreign key ("tenant_id", "entry_id", "participant_id") references "entries" ("tenant_id", "id", "participant_id") on update no action on delete cascade;

alter table "administrative_entry_import_rows" add constraint "fk_administrative_entry_import_rows_import" foreign key ("tenant_id", "import_id") references "administrative_entry_imports" ("tenant_id", "id") on update no action on delete cascade;

alter table "administrative_entry_imports" add constraint "administrative_entry_imports_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "administrative_entry_imports" add constraint "fk_administrative_entry_imports_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "administrative_entry_imports" add constraint "fk_administrative_entry_imports_item" foreign key ("tenant_id", "batch_id", "item_id") references "assessment_items" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "administrative_entry_imports" add constraint "fk_administrative_entry_imports_item_revision" foreign key ("tenant_id", "item_id", "item_revision_id") references "assessment_item_revisions" ("tenant_id", "item_id", "id") on update no action on delete restrict;

alter table "administrative_entry_imports" add constraint "fk_administrative_entry_imports_source_attachment" foreign key ("tenant_id", "source_attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete restrict;

alter table "administrative_record_operation_events" add constraint "administrative_record_operation_events_tenant_id_tenants_id_fke" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "administrative_record_operation_events" add constraint "fk_administrative_record_operation_events_operation" foreign key ("tenant_id", "operation_id") references "administrative_record_operations" ("tenant_id", "id") on update no action on delete cascade;

alter table "administrative_record_operation_rows" add constraint "administrative_record_operation_rows_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "administrative_record_operation_rows" add constraint "fk_administrative_record_operation_rows_entry" foreign key ("tenant_id", "entry_id", "participant_id") references "entries" ("tenant_id", "id", "participant_id") on update no action on delete cascade;

alter table "administrative_record_operation_rows" add constraint "fk_administrative_record_operation_rows_operation" foreign key ("tenant_id", "operation_id") references "administrative_record_operations" ("tenant_id", "id") on update no action on delete cascade;

alter table "administrative_record_operations" add constraint "administrative_record_operations_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "administrative_record_operations" add constraint "fk_administrative_record_operations_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "administrative_record_operations" add constraint "fk_administrative_record_operations_item" foreign key ("tenant_id", "batch_id", "item_id") references "assessment_items" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "administrative_record_operations" add constraint "fk_administrative_record_operations_item_revision" foreign key ("tenant_id", "item_id", "item_revision_id") references "assessment_item_revisions" ("tenant_id", "item_id", "id") on update no action on delete cascade;

alter table "administrative_record_operations" add constraint "chk_administrative_record_operations_target_kind" check ("target_kind" in ('people', 'organization'));

alter table "assessment_batches" add constraint "assessment_batches_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_batches" add constraint "fk_assessment_batches_current_phase" foreign key ("tenant_id", "id", "current_phase_id") references "batch_phases" ("tenant_id", "batch_id", "id") on update no action on delete set null (current_phase_id);

alter table "assessment_batches" add constraint "chk_assessment_batches_config_revision_non_negative" check (config_revision >= 0);

alter table "assessment_batches" add constraint "chk_assessment_batches_name_not_blank" check (btrim(name) <> ''::text);

alter table "assessment_batches" add constraint "chk_assessment_batches_status" check ("status" in ('draft', 'active', 'archived'));

alter table "assessment_batches" add constraint "chk_assessment_batches_timezone_not_blank" check (btrim(timezone) <> ''::text);

alter table "assessment_formula_draft_revisions" add constraint "assessment_formula_draft_revisions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_formula_draft_revisions" add constraint "fk_assessment_formula_draft_revisions_function" foreign key ("tenant_id", "function_id") references "assessment_formula_functions" ("tenant_id", "id") on update no action on delete cascade;

alter table "assessment_formula_draft_revisions" add constraint "chk_assessment_formula_draft_revisions_candidate" check ((candidate_ref IS NULL) = (candidate_edited IS NULL));

alter table "assessment_formula_draft_revisions" add constraint "chk_assessment_formula_draft_revisions_origin" check ("origin" in ('created', 'saved', 'restored-from-version', 'restored-from-draft', 'copied-from-template', 'migration'));

alter table "assessment_formula_functions" add constraint "assessment_formula_functions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_formula_functions" add constraint "chk_assessment_formula_functions_name_not_blank" check (btrim(name) <> ''::text);

alter table "assessment_formula_share_scopes" add constraint "assessment_formula_share_scopes_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_formula_share_scopes" add constraint "fk_assessment_formula_share_scopes_node" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete cascade;

alter table "assessment_formula_share_scopes" add constraint "fk_assessment_formula_share_scopes_version" foreign key ("tenant_id", "version_id") references "assessment_formula_versions" ("tenant_id", "id") on update no action on delete cascade;

alter table "assessment_formula_versions" add constraint "assessment_formula_versions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_formula_versions" add constraint "fk_assessment_formula_versions_function" foreign key ("tenant_id", "function_id") references "assessment_formula_functions" ("tenant_id", "id") on update no action on delete restrict;

alter table "assessment_formula_versions" add constraint "chk_assessment_formula_versions_release_name_not_blank" check ((release_name IS NULL) OR (btrim(release_name) <> ''::text));

alter table "assessment_item_revisions" add constraint "assessment_item_revisions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_item_revisions" add constraint "fk_assessment_item_revisions_item" foreign key ("tenant_id", "item_id") references "assessment_items" ("tenant_id", "id") on update no action on delete cascade;

alter table "assessment_item_revisions" add constraint "chk_assessment_item_revisions_no_positive" check (revision_no >= 1);

alter table "assessment_items" add constraint "assessment_items_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_items" add constraint "fk_assessment_items_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "assessment_items" add constraint "fk_assessment_items_current_revision" foreign key ("tenant_id", "id", "current_revision_id") references "assessment_item_revisions" ("tenant_id", "item_id", "id") on update no action on delete set null (current_revision_id);

alter table "assessment_items" add constraint "fk_assessment_items_score_group" foreign key ("tenant_id", "batch_id", "score_group_id") references "score_groups" ("tenant_id", "batch_id", "id") on update no action on delete restrict;

alter table "assessment_items" add constraint "chk_assessment_items_item_type_format" check (item_type ~ '^[a-z0-9]+(?:[.-][a-z0-9]+)*$'::text);

alter table "assessment_items" add constraint "chk_assessment_items_max_entries_positive" check ((max_entries IS NULL) OR (max_entries >= 1));

alter table "assessment_items" add constraint "chk_assessment_items_status" check ("status" in ('draft', 'active', 'voided'));

alter table "assessment_items" add constraint "chk_assessment_items_title_not_blank" check (btrim(title) <> ''::text);

alter table "assessment_items" add constraint "chk_assessment_items_void_state_shape" check (((status <> 'voided'::text) AND (voided_at IS NULL) AND (voided_by IS NULL) AND (void_reason IS NULL)) OR ((status = 'voided'::text) AND (voided_at IS NOT NULL) AND (voided_by IS NOT NULL) AND (btrim(void_reason) <> ''::text)));

alter table "assist_candidate_revisions" add constraint "chk_assist_candidate_revisions_author" check (((author = 'model'::text) AND (created_by_user_id IS NULL)) OR ((author = 'person'::text) AND (created_by_user_id IS NOT NULL)));

alter table "assist_formula_rounds" add constraint "chk_assist_formula_rounds_tried" check ((verdict IS NULL) <> (evaluation_error IS NULL));

alter table "assist_inputs" add constraint "chk_assist_inputs_kind" check (((kind = ANY (ARRAY['text'::character varying, 'formula'::character varying])) AND (text IS NOT NULL) AND (bytes IS NULL)) OR ((kind = 'image'::text) AND (bytes IS NOT NULL) AND (media_type IS NOT NULL) AND (text IS NULL)));

alter table "assist_runs" add constraint "chk_assist_runs_scope" check (((purpose = 'assessment-assist.item-proposal'::text) AND (batch_id IS NOT NULL) AND (function_id IS NULL) AND (base_draft_revision IS NULL)) OR ((purpose = 'assessment-assist.formula-candidate'::text) AND (batch_id IS NULL) AND (function_id IS NOT NULL) AND (base_draft_revision IS NOT NULL)));

alter table "assist_runs" add constraint "chk_assist_runs_status" check ("status" in ('queued', 'running', 'succeeded', 'failed', 'cancelled'));

alter table "assistant_messages" add constraint "fk_assistant_turn" foreign key ("tenant_id", "conversation_id", "turn_id") references "assistant_turns" ("tenant_id", "conversation_id", "id") on update no action on delete cascade;

alter table "assistant_turns" add constraint "fk_assistant_conversation" foreign key ("tenant_id", "conversation_id") references "assistant_conversations" ("tenant_id", "id") on update no action on delete cascade;

alter table "audit_events" add constraint "audit_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "audit_events" add constraint "chk_audit_events_action_code_format" check (action_code ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'::text);

alter table "audit_events" add constraint "chk_audit_events_actor_kind" check ("actor_kind" in ('user', 'system', 'service', 'anonymous'));

alter table "audit_events" add constraint "chk_audit_events_outcome" check ("outcome" in ('success', 'denied', 'failure'));

alter table "audit_events" add constraint "chk_audit_events_source" check ("source" in ('http', 'job', 'cli', 'system'));

alter table "auth_flows" add constraint "auth_flows_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "auth_flows" add constraint "fk_auth_flows_provider" foreign key ("tenant_id", "auth_provider_id") references "auth_providers" ("tenant_id", "id") on update no action on delete restrict;

alter table "auth_flows" add constraint "fk_auth_flows_session" foreign key ("tenant_id", "session_id") references "sessions" ("tenant_id", "id") on update no action on delete cascade;

alter table "auth_flows" add constraint "fk_auth_flows_user" foreign key ("tenant_id", "user_id") references "users" ("tenant_id", "id") on update no action on delete restrict;

alter table "auth_flows" add constraint "chk_auth_flows_bind" check ((purpose = 'bind'::text) = ((user_id IS NOT NULL) AND (session_id IS NOT NULL)));

alter table "auth_flows" add constraint "chk_auth_flows_device" check ("device" in ('personal', 'shared'));

alter table "auth_flows" add constraint "chk_auth_flows_purpose" check ("purpose" in ('login', 'bind'));

alter table "auth_provider_user_types" add constraint "auth_provider_user_types_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "auth_provider_user_types" add constraint "fk_auth_provider_user_types_provider" foreign key ("tenant_id", "auth_provider_id") references "auth_providers" ("tenant_id", "id") on update no action on delete cascade;

alter table "auth_provider_user_types" add constraint "fk_auth_provider_user_types_type" foreign key ("tenant_id", "user_type_id") references "user_types" ("tenant_id", "id") on update no action on delete cascade;

alter table "auth_providers" add constraint "auth_providers_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "auth_providers" add constraint "chk_auth_providers_audience_mode" check ((audience_mode = 'unrestricted'::text) OR (audience_mode = 'allow-list'::text));

alter table "auth_providers" add constraint "chk_auth_providers_code_format" check (code ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "auth_providers" add constraint "chk_auth_providers_deleted_is_disabled" check ((deleted_at IS NULL) OR (enabled = false));

alter table "auth_providers" add constraint "chk_auth_providers_prominence" check ((prominence = 'primary'::text) OR (prominence = 'secondary'::text));

alter table "auth_providers" add constraint "chk_auth_providers_recommended_is_primary" check ((recommended = false) OR (prominence = 'primary'::text));

alter table "auth_providers" add constraint "chk_auth_providers_sort_order_non_negative" check (sort_order >= 0);

alter table "auth_providers" add constraint "chk_auth_providers_type_format" check (type ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "auth_rate_limit_buckets" add constraint "auth_rate_limit_buckets_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_access_denies" add constraint "batch_access_denies_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_access_denies" add constraint "fk_batch_access_denies_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_access_denies" add constraint "fk_batch_access_denies_subject" foreign key ("tenant_id", "subject_id") references "users" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_access_source_permissions" add constraint "batch_access_source_permissions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_access_source_permissions" add constraint "fk_batch_access_source_permissions_source" foreign key ("tenant_id", "source_id") references "batch_access_sources" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_access_sources" add constraint "batch_access_sources_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_access_sources" add constraint "fk_batch_access_sources_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_access_sources" add constraint "fk_batch_access_sources_subject" foreign key ("tenant_id", "subject_id") references "users" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_access_sources" add constraint "chk_batch_access_sources_origin" check ("origin" in ('inherited', 'explicit'));

alter table "batch_config_revisions" add constraint "batch_config_revisions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_config_revisions" add constraint "fk_batch_config_revisions_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_config_revisions" add constraint "chk_batch_config_revisions_revision_positive" check (revision >= 1);

alter table "batch_lifecycle_events" add constraint "batch_lifecycle_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_lifecycle_events" add constraint "fk_batch_lifecycle_events_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_lifecycle_events" add constraint "chk_batch_lifecycle_events_kind" check ("kind" in ('archived', 'reopened'));

alter table "batch_lifecycle_events" add constraint "chk_batch_lifecycle_events_reopen_reason" check ((kind <> 'reopened'::text) OR (btrim(COALESCE(reason, ''::text)) <> ''::text));

alter table "batch_management_anchors" add constraint "batch_management_anchors_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_management_anchors" add constraint "fk_batch_management_anchors_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_management_anchors" add constraint "fk_batch_management_anchors_node" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete restrict;

alter table "batch_participant_events" add constraint "batch_participant_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_participant_events" add constraint "fk_batch_participant_events_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_participant_events" add constraint "fk_batch_participant_events_participant" foreign key ("tenant_id", "batch_id", "participant_id") references "batch_participants" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "batch_participant_events" add constraint "chk_batch_participant_events_kind" check ("kind" in ('included', 'excluded', 'readmitted', 'placement-synced', 'placement-kept'));

alter table "batch_participants" add constraint "batch_participants_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_participants" add constraint "fk_batch_participants_anchor_node" foreign key ("tenant_id", "assessment_anchor_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete restrict;

alter table "batch_participants" add constraint "fk_batch_participants_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_participants" add constraint "fk_batch_participants_user" foreign key ("tenant_id", "user_id") references "users" ("tenant_id", "id") on update no action on delete restrict;

alter table "batch_participants" add constraint "fk_batch_participants_user_type" foreign key ("tenant_id", "user_type_id") references "user_types" ("tenant_id", "id") on update no action on delete restrict;

alter table "batch_participants" add constraint "chk_batch_participants_status" check ("status" in ('active', 'excluded'));

alter table "batch_phases" add constraint "batch_phases_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_phases" add constraint "fk_batch_phases_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_phases" add constraint "chk_batch_phases_display_name_not_blank" check (btrim(display_name) <> ''::text);

alter table "batch_phases" add constraint "chk_batch_phases_ordinal_non_negative" check (ordinal >= 0);

alter table "batch_phases" add constraint "chk_batch_phases_phase_key_format" check (phase_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "directory_import_events" add constraint "directory_import_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "directory_import_events" add constraint "chk_directory_import_events_kind" check ("kind" in ('reversed', 'nodes-cleaned'));

alter table "directory_import_nodes" add constraint "directory_import_nodes_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "directory_import_nodes" add constraint "chk_directory_import_nodes_disposition" check ("disposition" in ('created', 'reused'));

alter table "directory_import_rows" add constraint "directory_import_rows_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "directory_import_rows" add constraint "chk_directory_import_rows_disposition" check ("disposition" in ('created', 'existing'));

alter table "directory_imports" add constraint "directory_imports_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "entries" add constraint "entries_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "entries" add constraint "fk_entries_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "entries" add constraint "fk_entries_current_recognition" foreign key ("tenant_id", "id", "current_recognition_id") references "entry_recognitions" ("tenant_id", "entry_id", "id") on update no action on delete set null (current_recognition_id);

alter table "entries" add constraint "fk_entries_current_review_instance" foreign key ("tenant_id", "id", "current_review_instance_id") references "review_instances" ("tenant_id", "entry_id", "id") on update no action on delete set null (current_review_instance_id);

alter table "entries" add constraint "fk_entries_current_revision" foreign key ("tenant_id", "id", "current_revision_id") references "entry_revisions" ("tenant_id", "entry_id", "id") on update no action on delete set null (current_revision_id);

alter table "entries" add constraint "fk_entries_item" foreign key ("tenant_id", "batch_id", "item_id") references "assessment_items" ("tenant_id", "batch_id", "id") on update no action on delete restrict;

alter table "entries" add constraint "fk_entries_last_submitted_revision" foreign key ("tenant_id", "id", "last_submitted_revision_id") references "entry_revisions" ("tenant_id", "entry_id", "id") on update no action on delete restrict;

alter table "entries" add constraint "fk_entries_participant" foreign key ("tenant_id", "batch_id", "participant_id") references "batch_participants" ("tenant_id", "batch_id", "id") on update no action on delete restrict;

alter table "entries" add constraint "chk_entries_approved_has_recognition" check ((status <> 'approved'::text) OR (current_recognition_id IS NOT NULL));

alter table "entries" add constraint "chk_entries_attention" check ((participant_seen_revision >= 0) AND (participant_attention_revision >= participant_seen_revision));

alter table "entries" add constraint "chk_entries_handed_in" check ((status = ANY (ARRAY['draft'::character varying, 'voided'::character varying])) OR (last_submitted_revision_id IS NOT NULL));

alter table "entries" add constraint "chk_entries_source" check ("source" in ('self', 'proxy', 'record', 'import', 'system'));

alter table "entries" add constraint "chk_entries_status" check ("status" in ('draft', 'in_review', 'needs_revision', 'approved', 'rejected', 'voided'));

alter table "entry_events" add constraint "entry_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "entry_events" add constraint "fk_entry_events_cause_revision" foreign key ("tenant_id", "cause_revision_id") references "assessment_item_revisions" ("tenant_id", "id") on update no action on delete set null (cause_revision_id);

alter table "entry_events" add constraint "fk_entry_events_entry" foreign key ("tenant_id", "entry_id") references "entries" ("tenant_id", "id") on update no action on delete cascade;

alter table "entry_events" add constraint "chk_entry_events_kind_format" check (kind ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "entry_recognitions" add constraint "entry_recognitions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_entry" foreign key ("tenant_id", "batch_id", "entry_id") references "entries" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_entry_item" foreign key ("tenant_id", "entry_id", "item_id") references "entries" ("tenant_id", "id", "item_id") on update no action on delete cascade;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_entry_revision" foreign key ("tenant_id", "entry_id", "entry_revision_id") references "entry_revisions" ("tenant_id", "entry_id", "id") on update no action on delete cascade;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_item_revision" foreign key ("tenant_id", "item_id", "item_revision_id") references "assessment_item_revisions" ("tenant_id", "item_id", "id") on update no action on delete restrict;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_review_event" foreign key ("tenant_id", "review_instance_id", "review_event_id") references "review_events" ("tenant_id", "review_instance_id", "id") on update no action on delete restrict;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_review_instance" foreign key ("tenant_id", "entry_id", "review_instance_id") references "review_instances" ("tenant_id", "entry_id", "id") on update no action on delete restrict;

alter table "entry_recognitions" add constraint "fk_entry_recognitions_supersedes" foreign key ("tenant_id", "entry_id", "supersedes_id") references "entry_recognitions" ("tenant_id", "entry_id", "id") on update no action on delete set null (supersedes_id);

alter table "entry_recognitions" add constraint "chk_entry_recognitions_review_shape" check (((source <> 'review'::text) AND (review_instance_id IS NULL) AND (review_event_id IS NULL)) OR ((source = 'review'::text) AND (review_instance_id IS NOT NULL) AND (review_event_id IS NOT NULL)));

alter table "entry_recognitions" add constraint "chk_entry_recognitions_source" check ("source" in ('review', 'record', 'import', 'system', 'redetermination'));

alter table "entry_recognitions" add constraint "chk_entry_recognitions_values_object" check (jsonb_typeof("values") = 'object'::text);

alter table "entry_revision_attachments" add constraint "entry_revision_attachments_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "entry_revision_attachments" add constraint "fk_entry_revision_attachments_attachment" foreign key ("tenant_id", "attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete restrict;

alter table "entry_revision_attachments" add constraint "fk_entry_revision_attachments_revision" foreign key ("tenant_id", "revision_id") references "entry_revisions" ("tenant_id", "id") on update no action on delete cascade;

alter table "entry_revision_attachments" add constraint "chk_entry_revision_attachments_position_non_negative" check ("position" >= 0);

alter table "entry_revisions" add constraint "entry_revisions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "entry_revisions" add constraint "fk_entry_revisions_entry" foreign key ("tenant_id", "entry_id") references "entries" ("tenant_id", "id") on update no action on delete cascade;

alter table "entry_revisions" add constraint "fk_entry_revisions_entry_item" foreign key ("tenant_id", "entry_id", "item_id") references "entries" ("tenant_id", "id", "item_id") on update no action on delete cascade;

alter table "entry_revisions" add constraint "fk_entry_revisions_item_revision" foreign key ("tenant_id", "item_id", "item_revision_id") references "assessment_item_revisions" ("tenant_id", "item_id", "id") on update no action on delete restrict;

alter table "entry_revisions" add constraint "chk_entry_revisions_no_positive" check (revision_no >= 1);

alter table "entry_revisions" add constraint "chk_entry_revisions_record_two_people" check (((source <> 'record'::text) AND (source <> 'import'::text)) OR (actor_id <> subject_id));

alter table "entry_revisions" add constraint "chk_entry_revisions_source" check ("source" in ('self', 'proxy', 'record', 'import', 'system'));

alter table "llm_calls" add constraint "chk_llm_calls_data_class" check ("data_class" in ('synthetic', 'public', 'tenant_content', 'personal'));

alter table "llm_calls" add constraint "chk_llm_calls_reserved_cost" check (reserved_cost_micros >= 0);

alter table "llm_calls" add constraint "chk_llm_calls_settled" check (((status = 'reserved'::text) = (settled_at IS NULL)) AND ((status = 'reserved'::text) = (cost_micros IS NULL)));

alter table "llm_calls" add constraint "chk_llm_calls_status" check ("status" in ('reserved', 'succeeded', 'invalid_output', 'failed', 'unknown'));

alter table "llm_tenant_confirmations" add constraint "chk_llm_tenant_confirmations_end" check (((ended_at IS NULL) = (end_reason IS NULL)) AND ((end_reason IS NULL) OR (end_reason = ANY (ARRAY['disabled'::character varying, 'superseded'::character varying]))));

alter table "llm_tenant_confirmations" add constraint "chk_llm_tenant_confirmations_kind" check ("kind" in ('enable', 'reconfirm', 'update'));

alter table "llm_tenant_switches" add constraint "chk_llm_tenant_switches_generation" check (generation >= 0);

alter table "llm_tenant_switches" add constraint "chk_llm_tenant_switches_terms" check ((NOT enabled) OR (terms_version IS NOT NULL));

alter table "org_nodes" add constraint "fk_org_nodes_org_type" foreign key ("tenant_id", "org_type_id") references "org_types" ("tenant_id", "id") on update no action on delete restrict;

alter table "org_nodes" add constraint "fk_org_nodes_parent" foreign key ("tenant_id", "parent_id") references "org_nodes" ("tenant_id", "id") on update no action on delete restrict;

alter table "org_nodes" add constraint "org_nodes_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "org_nodes" add constraint "chk_org_nodes_depth_non_negative" check (depth >= 0);

alter table "org_nodes" add constraint "chk_org_nodes_name_not_blank" check (btrim(name) <> ''::text);

alter table "org_nodes" add constraint "chk_org_nodes_parent_not_self" check ((parent_id IS NULL) OR (parent_id <> id));

alter table "org_nodes" add constraint "chk_org_nodes_sort_order_non_negative" check (sort_order >= 0);

alter table "org_type_rules" add constraint "fk_org_type_rules_child" foreign key ("tenant_id", "child_type_id") references "org_types" ("tenant_id", "id") on update no action on delete cascade;

alter table "org_type_rules" add constraint "fk_org_type_rules_parent" foreign key ("tenant_id", "parent_type_id") references "org_types" ("tenant_id", "id") on update no action on delete cascade;

alter table "org_type_rules" add constraint "org_type_rules_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "org_type_rules" add constraint "chk_org_type_rules_no_self_loop" check (parent_type_id <> child_type_id);

alter table "org_types" add constraint "org_types_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "org_types" add constraint "chk_org_types_name_not_blank" check (btrim(name) <> ''::text);

alter table "org_types" add constraint "chk_org_types_sort_order_non_negative" check (sort_order >= 0);

alter table "permissions" add constraint "chk_permissions_code_format" check (code ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'::text);

alter table "permissions" add constraint "chk_permissions_target_kind" check ("target_kind" in ('tenant', 'org-node'));

alter table "phase_events" add constraint "fk_phase_events_phase" foreign key ("tenant_id", "phase_id") references "batch_phases" ("tenant_id", "id") on update no action on delete cascade;

alter table "phase_events" add constraint "phase_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "phase_events" add constraint "chk_phase_events_kind_format" check (kind ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "phase_item_scopes" add constraint "fk_phase_item_scopes_item" foreign key ("tenant_id", "item_id") references "assessment_items" ("tenant_id", "id") on update no action on delete cascade;

alter table "phase_item_scopes" add constraint "fk_phase_item_scopes_phase" foreign key ("tenant_id", "phase_id") references "batch_phases" ("tenant_id", "id") on update no action on delete cascade;

alter table "phase_item_scopes" add constraint "phase_item_scopes_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "phase_participant_scopes" add constraint "fk_phase_participant_scopes_participant" foreign key ("tenant_id", "participant_id") references "batch_participants" ("tenant_id", "id") on update no action on delete cascade;

alter table "phase_participant_scopes" add constraint "fk_phase_participant_scopes_phase" foreign key ("tenant_id", "phase_id") references "batch_phases" ("tenant_id", "id") on update no action on delete cascade;

alter table "phase_participant_scopes" add constraint "phase_participant_scopes_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "phase_templates" add constraint "phase_templates_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "phase_templates" add constraint "chk_phase_templates_kind" check ("kind" in ('timeline', 'phase'));

alter table "phase_templates" add constraint "chk_phase_templates_name_not_blank" check (btrim(name) <> ''::text);

alter table "phase_templates" add constraint "chk_phase_templates_version_positive" check (version >= 1);

alter table "review_events" add constraint "fk_review_events_instance" foreign key ("tenant_id", "review_instance_id") references "review_instances" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_events" add constraint "review_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_events" add constraint "chk_review_events_kind_format" check (kind ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "review_instances" add constraint "fk_review_instances_appealed" foreign key ("tenant_id", "entry_id", "appealed_instance_id") references "review_instances" ("tenant_id", "entry_id", "id") on update no action on delete restrict;

alter table "review_instances" add constraint "fk_review_instances_appealed_event" foreign key ("tenant_id", "entry_id", "appealed_event_id") references "entry_events" ("tenant_id", "entry_id", "id") on update no action on delete restrict;

alter table "review_instances" add constraint "fk_review_instances_appealed_recognition" foreign key ("tenant_id", "entry_id", "appealed_recognition_id") references "entry_recognitions" ("tenant_id", "entry_id", "id") on update no action on delete restrict;

alter table "review_instances" add constraint "fk_review_instances_entry" foreign key ("tenant_id", "entry_id") references "entries" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_instances" add constraint "fk_review_instances_policy_revision" foreign key ("tenant_id", "policy_revision_id") references "assessment_item_revisions" ("tenant_id", "id") on update no action on delete restrict;

alter table "review_instances" add constraint "fk_review_instances_recognition_revision" foreign key ("tenant_id", "recognition_revision_id") references "assessment_item_revisions" ("tenant_id", "id") on update no action on delete restrict;

alter table "review_instances" add constraint "fk_review_instances_revision" foreign key ("tenant_id", "entry_id", "revision_id") references "entry_revisions" ("tenant_id", "entry_id", "id") on update no action on delete cascade;

alter table "review_instances" add constraint "fk_review_instances_supersedes" foreign key ("tenant_id", "supersedes_instance_id") references "review_instances" ("tenant_id", "id") on update no action on delete set null (supersedes_instance_id);

alter table "review_instances" add constraint "review_instances_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_instances" add constraint "chk_review_instances_appealed_one" check ((((origin = 'appeal'::text) OR (origin = 'reopen'::text)) AND (num_nonnulls(appealed_instance_id, appealed_recognition_id, appealed_event_id) = 1)) OR ((origin <> 'appeal'::text) AND (origin <> 'reopen'::text) AND (appealed_instance_id IS NULL) AND (appealed_recognition_id IS NULL) AND (appealed_event_id IS NULL)));

alter table "review_instances" add constraint "chk_review_instances_blocked_reason_shape" check (((state <> 'blocked'::text) AND (blocked_reason IS NULL)) OR ((state = 'blocked'::text) AND (blocked_reason IS NOT NULL)));

alter table "review_instances" add constraint "chk_review_instances_initiator" check ("initiator" in ('participant', 'staff'));

alter table "review_instances" add constraint "chk_review_instances_lifecycle_shape" check (((state <> 'completed'::text) AND (completed_at IS NULL) AND (outcome IS NULL)) OR ((state = 'completed'::text) AND (completed_at IS NOT NULL) AND (outcome IS NOT NULL)));

alter table "review_instances" add constraint "chk_review_instances_origin" check ("origin" in ('initial', 'appeal', 'reopen', 'reroute'));

alter table "review_instances" add constraint "chk_review_instances_round_positive" check (round_no >= 1);

alter table "review_instances" add constraint "chk_review_instances_route" check ("current_route" in ('normal', 'escalation'));

alter table "review_instances" add constraint "chk_review_instances_standing_place" check (((current_node_id IS NULL) = (current_node_path IS NULL)) AND ((current_node_id IS NOT NULL) OR (state = 'completed'::text) OR ((state = 'blocked'::text) AND (blocked_reason = 'no-assignee'::text))));

alter table "review_instances" add constraint "chk_review_instances_state" check ("state" in ('active', 'blocked', 'awaiting_supplement', 'completed'));

alter table "review_panel_assignments" add constraint "fk_review_panel_assignments_panel" foreign key ("tenant_id", "panel_id") references "review_panels" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_panel_assignments" add constraint "review_panel_assignments_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_panel_assignments" add constraint "chk_review_panel_assignments_ended_shape" check (((ended_at IS NULL) AND (ended_reason IS NULL)) OR ((ended_at IS NOT NULL) AND (ended_reason IS NOT NULL)));

alter table "review_panel_assignments" add constraint "chk_review_panel_assignments_seat_positive" check (seat_no >= 1);

alter table "review_panels" add constraint "fk_review_panels_instance" foreign key ("tenant_id", "review_instance_id") references "review_instances" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_panels" add constraint "review_panels_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_panels" add constraint "chk_review_panels_lifecycle_shape" check (((state = 'open'::text) AND (resolution IS NULL) AND (closed_at IS NULL)) OR ((state = 'resolved'::text) AND (resolution IS NOT NULL) AND (closed_at IS NOT NULL)) OR ((state = 'superseded'::text) AND (resolution IS NULL) AND (closed_at IS NOT NULL)));

alter table "review_panels" add constraint "chk_review_panels_seat_count_positive" check (seat_count >= 1);

alter table "review_panels" add constraint "chk_review_panels_state" check ("state" in ('open', 'resolved', 'superseded'));

alter table "review_supplement_attachments" add constraint "fk_review_supplement_attachments_attachment" foreign key ("tenant_id", "attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete restrict;

alter table "review_supplement_attachments" add constraint "fk_review_supplement_attachments_response" foreign key ("tenant_id", "response_id") references "review_supplement_responses" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_supplement_attachments" add constraint "review_supplement_attachments_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_supplement_attachments" add constraint "chk_review_supplement_attachments_position_non_negative" check ("position" >= 0);

alter table "review_supplement_requests" add constraint "fk_review_supplement_requests_instance" foreign key ("tenant_id", "review_instance_id") references "review_instances" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_supplement_requests" add constraint "review_supplement_requests_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_supplement_requests" add constraint "chk_review_supplement_requests_instructions_not_blank" check (btrim(instructions) <> ''::text);

alter table "review_supplement_requests" add constraint "chk_review_supplement_requests_lifecycle_shape" check (((status = 'open'::text) AND (answered_at IS NULL) AND (cancelled_at IS NULL) AND (cancelled_by IS NULL)) OR ((status = 'answered'::text) AND (answered_at IS NOT NULL) AND (cancelled_at IS NULL) AND (cancelled_by IS NULL)) OR ((status = 'cancelled'::text) AND (cancelled_at IS NOT NULL) AND (cancelled_by IS NOT NULL) AND (answered_at IS NULL)) OR ((status = 'superseded'::text) AND (cancelled_at IS NOT NULL) AND (cancelled_by IS NULL) AND (answered_at IS NULL)));

alter table "review_supplement_requests" add constraint "chk_review_supplement_requests_no_positive" check (request_no >= 1);

alter table "review_supplement_requests" add constraint "chk_review_supplement_requests_status" check ("status" in ('open', 'answered', 'cancelled', 'superseded'));

alter table "review_supplement_responses" add constraint "fk_review_supplement_responses_request" foreign key ("tenant_id", "request_id") references "review_supplement_requests" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_supplement_responses" add constraint "review_supplement_responses_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_votes" add constraint "fk_review_votes_assignment" foreign key ("tenant_id", "assignment_id") references "review_panel_assignments" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_votes" add constraint "fk_review_votes_panel" foreign key ("tenant_id", "panel_id") references "review_panels" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_votes" add constraint "review_votes_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_votes" add constraint "chk_review_votes_decision" check ("decision" in ('approve', 'reject'));

alter table "role_allowed_org_types" add constraint "fk_role_allowed_org_types_role" foreign key ("tenant_id", "role_id") references "roles" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_allowed_org_types" add constraint "fk_role_allowed_org_types_type" foreign key ("tenant_id", "org_type_id") references "org_types" ("tenant_id", "id") on update no action on delete restrict;

alter table "role_allowed_org_types" add constraint "role_allowed_org_types_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "role_allowed_user_types" add constraint "fk_role_allowed_user_types_role" foreign key ("tenant_id", "role_id") references "roles" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_allowed_user_types" add constraint "fk_role_allowed_user_types_type" foreign key ("tenant_id", "user_type_id") references "user_types" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_allowed_user_types" add constraint "role_allowed_user_types_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "role_grant_rules" add constraint "fk_role_grant_rules_granter" foreign key ("tenant_id", "granter_role_id") references "roles" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_grant_rules" add constraint "fk_role_grant_rules_target" foreign key ("tenant_id", "target_role_id") references "roles" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_grant_rules" add constraint "role_grant_rules_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "role_grants" add constraint "fk_role_grants_node" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete restrict;

alter table "role_grants" add constraint "fk_role_grants_role" foreign key ("tenant_id", "role_id") references "roles" ("tenant_id", "id") on update no action on delete restrict;

alter table "role_grants" add constraint "fk_role_grants_user" foreign key ("tenant_id", "user_id") references "users" ("tenant_id", "id") on update no action on delete restrict;

alter table "role_grants" add constraint "role_grants_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "role_grants" add constraint "chk_role_grants_anchor" check ((org_node_id IS NULL) = (coverage IS NULL));

alter table "role_grants" add constraint "chk_role_grants_coverage" check ("coverage" in ('self', 'subtree'));

alter table "role_grants" add constraint "chk_role_grants_resource" check (num_nonnulls(resource_namespace, resource_type, resource_id) = ANY (ARRAY[0, 3]));

alter table "role_grants" add constraint "chk_role_grants_validity" check ((valid_from IS NULL) OR (valid_until IS NULL) OR (valid_from < valid_until));

alter table "role_permissions" add constraint "fk_role_permissions_role" foreign key ("tenant_id", "role_id") references "roles" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_permissions" add constraint "role_permissions_permission_id_permissions_id_fkey" foreign key ("permission_id") references "permissions" ("id") on update no action on delete cascade;

alter table "role_permissions" add constraint "role_permissions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "roles" add constraint "roles_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "roles" add constraint "chk_roles_all_active_is_system" check ((permission_mode <> 'all-active'::text) OR (NOT (system_key IS DISTINCT FROM 'tenant-admin'::text)));

alter table "roles" add constraint "chk_roles_anchor_kind" check ((kind = 'org'::text) = (anchor_mode IS NOT NULL));

alter table "roles" add constraint "chk_roles_anchor_mode" check ((anchor_mode IS NULL) OR (anchor_mode = 'unrestricted'::text) OR (anchor_mode = 'allow-list'::text));

alter table "roles" add constraint "chk_roles_code_format" check (code ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "roles" add constraint "chk_roles_eligibility_mode" check ("eligibility_mode" in ('unrestricted', 'allow-list'));

alter table "roles" add constraint "chk_roles_kind" check ("kind" in ('tenant', 'org'));

alter table "roles" add constraint "chk_roles_name_not_blank" check (btrim(name) <> ''::text);

alter table "roles" add constraint "chk_roles_permission_mode" check ("permission_mode" in ('explicit', 'all-active'));

alter table "roles" add constraint "chk_roles_status" check ("status" in ('draft', 'active', 'disabled'));

alter table "roles" add constraint "chk_roles_tenant_admin_shape" check ((system_key <> 'tenant-admin'::text) OR ((permission_mode = 'all-active'::text) AND (kind = 'tenant'::text) AND (status = 'active'::text) AND assignable));

alter table "roster_imports" add constraint "fk_roster_imports_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "roster_imports" add constraint "roster_imports_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "score_groups" add constraint "fk_score_groups_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "score_groups" add constraint "fk_score_groups_parent" foreign key ("tenant_id", "batch_id", "parent_group_id") references "score_groups" ("tenant_id", "batch_id", "id") on update no action on delete restrict;

alter table "score_groups" add constraint "score_groups_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "score_groups" add constraint "chk_score_groups_floor_le_cap" check ((floor IS NULL) OR (cap IS NULL) OR (floor <= cap));

alter table "score_groups" add constraint "chk_score_groups_name_not_blank" check (btrim(name) <> ''::text);

alter table "secrets" add constraint "chk_secrets_auth_tag_length" check (octet_length(auth_tag) = 16);

alter table "secrets" add constraint "chk_secrets_nonce_length" check (octet_length(nonce) = 12);

alter table "session_auth_grants" add constraint "fk_session_auth_grants_provider" foreign key ("tenant_id", "auth_provider_id") references "auth_providers" ("tenant_id", "id") on update no action on delete restrict;

alter table "session_auth_grants" add constraint "fk_session_auth_grants_session" foreign key ("tenant_id", "session_id") references "sessions" ("tenant_id", "id") on update no action on delete cascade;

alter table "session_auth_grants" add constraint "session_auth_grants_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "sessions" add constraint "fk_sessions_binding" foreign key ("tenant_id", "auth_binding_id") references "user_auth_bindings" ("tenant_id", "id") on update no action on delete set null (auth_binding_id);

alter table "sessions" add constraint "fk_sessions_provider" foreign key ("tenant_id", "auth_provider_id") references "auth_providers" ("tenant_id", "id") on update no action on delete restrict;

alter table "sessions" add constraint "fk_sessions_user" foreign key ("tenant_id", "user_id") references "users" ("tenant_id", "id") on update no action on delete cascade;

alter table "sessions" add constraint "sessions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "sessions" add constraint "chk_sessions_device" check ("device" in ('personal', 'shared'));

alter table "sign_in_events" add constraint "sign_in_events_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "sign_in_events" add constraint "chk_sign_in_events_outcome" check ("outcome" in ('success', 'failure'));

alter table "storage_attachments" add constraint "chk_storage_attachments_bound_at" check ((status = 'staged'::text) = (bound_at IS NULL));

alter table "storage_attachments" add constraint "chk_storage_attachments_size" check (size >= 0);

alter table "storage_attachments" add constraint "chk_storage_attachments_status" check ("status" in ('staged', 'bound', 'retired'));

alter table "storage_upload_reservations" add constraint "chk_storage_upload_reservations_cleanup_after" check (cleanup_after >= grant_expires_at);

alter table "storage_upload_reservations" add constraint "chk_storage_upload_reservations_reserved_bytes" check (reserved_bytes > 0);

alter table "storage_upload_reservations" add constraint "chk_storage_upload_reservations_status" check ("status" in ('issued', 'completed', 'expired', 'failed'));

alter table "tenant_setting_values" add constraint "tenant_setting_values_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "tenant_setting_values" add constraint "chk_tenant_setting_values_setting_id_format" check (setting_id ~ '^[a-z0-9]+(-[a-z0-9]+)*/[a-z0-9]+(-[a-z0-9]+)*$'::text);

alter table "tenant_setting_values" add constraint "chk_tenant_setting_values_version_positive" check (version >= 1);

alter table "tenants" add constraint "chk_tenants_name_not_blank" check (btrim(name) <> ''::text);

alter table "tenants" add constraint "chk_tenants_slug_format" check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "user_auth_bindings" add constraint "fk_user_auth_bindings_provider" foreign key ("tenant_id", "auth_provider_id") references "auth_providers" ("tenant_id", "id") on update no action on delete restrict;

alter table "user_auth_bindings" add constraint "fk_user_auth_bindings_user" foreign key ("tenant_id", "user_id") references "users" ("tenant_id", "id") on update no action on delete restrict;

alter table "user_auth_bindings" add constraint "user_auth_bindings_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "user_email_challenges" add constraint "fk_user_email_challenges_user" foreign key ("tenant_id", "user_id") references "users" ("tenant_id", "id") on update no action on delete restrict;

alter table "user_email_challenges" add constraint "user_email_challenges_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "user_email_challenges" add constraint "chk_user_email_challenges_purpose" check ("purpose" in ('verify', 'reset', 'change'));

alter table "user_email_challenges" add constraint "chk_user_email_challenges_target" check ((purpose = 'reset'::text) = (target_email IS NULL));

alter table "user_type_allowed_org_types" add constraint "fk_user_type_allowed_org_types_org_type" foreign key ("tenant_id", "org_type_id") references "org_types" ("tenant_id", "id") on update no action on delete restrict;

alter table "user_type_allowed_org_types" add constraint "fk_user_type_allowed_org_types_type" foreign key ("tenant_id", "user_type_id") references "user_types" ("tenant_id", "id") on update no action on delete cascade;

alter table "user_type_allowed_org_types" add constraint "user_type_allowed_org_types_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "user_types" add constraint "user_types_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "user_types" add constraint "chk_user_types_code_format" check (code ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text);

alter table "user_types" add constraint "chk_user_types_name_not_blank" check (btrim(name) <> ''::text);

alter table "user_types" add constraint "chk_user_types_placement_mode" check ("placement_mode" in ('unrestricted', 'allow-list'));

alter table "user_types" add constraint "chk_user_types_sort_order_non_negative" check (sort_order >= 0);

alter table "users" add constraint "fk_users_primary_org_node" foreign key ("tenant_id", "primary_org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete set null (primary_org_node_id);

alter table "users" add constraint "fk_users_user_type" foreign key ("tenant_id", "user_type_id") references "user_types" ("tenant_id", "id") on update no action on delete set null (user_type_id);

alter table "users" add constraint "users_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "users" add constraint "chk_users_deleted_is_disabled" check ((deleted_at IS NULL) OR (enabled = false));

alter table "users" add constraint "chk_users_display_name_not_blank" check (btrim(display_name) <> ''::text);

alter table "users" add constraint "chk_users_email_normalized" check (email = lower(btrim(email)));

alter table "users" add constraint "chk_users_live_user_is_placed" check ((deleted_at IS NOT NULL) OR ((user_type_id IS NOT NULL) AND (primary_org_node_id IS NOT NULL)));

alter table "users" add constraint "chk_users_preferred_locale_tag" check (preferred_locale ~ '^[a-z]{2,3}(-[A-Z][A-Za-z0-9]{1,7})?$'::text);

-- qualy-baseline: @qualy/plugin-auth db/baseline/0001_tenant_session_lifecycle.sql 388492813996acfd
-- A direct tenant status update and a concurrent session creation must use
-- conflicting row locks, including while an older application is running.
create or replace function qualy_auth_session_tenant_guard()
returns trigger language plpgsql as $$
declare tenant_enabled boolean;
begin
  select enabled into tenant_enabled from tenants where id = new.tenant_id for share;
  if not coalesce(tenant_enabled, false) then
    raise exception 'tenant is not enabled' using errcode = '23514', constraint = 'chk_session_tenant_enabled';
  end if;
  return new;
end;
$$;

create or replace function qualy_auth_tenant_sessions_end()
returns trigger language plpgsql as $$
begin
  delete from sessions where tenant_id = new.id;
  return new;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'sessions'::regclass and tgname = 'qualy_auth_session_tenant_guard' and not tgisinternal) then
    create trigger qualy_auth_session_tenant_guard before insert on sessions
      for each row execute function qualy_auth_session_tenant_guard();
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'tenants'::regclass and tgname = 'qualy_auth_tenant_sessions_end' and not tgisinternal) then
    create trigger qualy_auth_tenant_sessions_end after update of enabled on tenants
      for each row when (old.enabled and not new.enabled)
      execute function qualy_auth_tenant_sessions_end();
  end if;
end;
$$;
