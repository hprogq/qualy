-- rollout: expand
create table "assist_adoptions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "candidate_id" uuid not null, "revision" int4 not null, "idempotency_key" uuid not null, "item_id" uuid not null, "adopted_by_user_id" uuid not null, "adopted_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_adoptions_candidate" on "assist_adoptions" ("candidate_id");

create unique index "uq_assist_adoptions_key" on "assist_adoptions" ("tenant_id", "idempotency_key");

create table "assist_candidate_revisions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "candidate_id" uuid not null, "revision" int4 not null, "proposal" jsonb not null, "score_group_id" uuid null, "policy_item_id" uuid null, "author" varchar(15) not null, "created_by_user_id" uuid null, "created_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_candidate_revisions_candidate_revision" on "assist_candidate_revisions" ("candidate_id", "revision");

create table "assist_candidates" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "run_id" uuid not null, "position" int4 not null, "created_at" timestamptz(6) not null, primary key ("id"));

CREATE INDEX idx_assist_candidates_run ON public.assist_candidates USING btree (run_id, "position");

create table "assist_inputs" ("run_id" uuid not null, "tenant_id" uuid not null, "kind" varchar(15) not null, "text" text null, "media_type" varchar(63) null, "bytes" bytea null, "digest" varchar(64) not null, "size" int4 not null, primary key ("run_id"));

create table "assist_run_steps" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "run_id" uuid not null, "seq" int4 not null, "code" varchar(31) not null, "at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_run_steps_run_seq" on "assist_run_steps" ("run_id", "seq");

create table "assist_runs" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "purpose" varchar(63) not null, "prompt_version" varchar(31) not null, "status" varchar(15) not null default 'queued', "llm_generation" int4 not null, "created_by_user_id" uuid not null, "created_at" timestamptz(6) not null, "lease_owner" varchar(63) null, "lease_generation" int4 not null default 0, "lease_expires_at" timestamptz(6) null, "attempts" int4 not null default 0, "started_at" timestamptz(6) null, "finished_at" timestamptz(6) null, "error_code" varchar(63) null, "expires_at" timestamptz(6) null, primary key ("id"));

create index "idx_assist_runs_batch_created" on "assist_runs" ("tenant_id", "batch_id", "created_at" DESC, "id" DESC);

create index "idx_assist_runs_claimable" on "assist_runs" ("created_at") where (status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[]);

create index "idx_assist_runs_expires" on "assist_runs" ("expires_at") where expires_at IS NOT NULL;

alter table "assist_candidate_revisions" add constraint "chk_assist_candidate_revisions_author" check (((author = 'model'::text) AND (created_by_user_id IS NULL)) OR ((author = 'person'::text) AND (created_by_user_id IS NOT NULL)));

alter table "assist_inputs" add constraint "chk_assist_inputs_kind" check (((kind = 'text'::text) AND (text IS NOT NULL) AND (bytes IS NULL)) OR ((kind = 'image'::text) AND (bytes IS NOT NULL) AND (media_type IS NOT NULL) AND (text IS NULL)));

alter table "assist_runs" add constraint "chk_assist_runs_status" check ("status" in ('queued', 'running', 'succeeded', 'failed', 'cancelled'));
