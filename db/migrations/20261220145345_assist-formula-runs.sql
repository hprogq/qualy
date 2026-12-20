-- rollout: expand
create table "assist_formula_adoptions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "round_id" uuid not null, "function_id" uuid not null, "from_draft_revision" int4 not null, "draft_revision" int4 not null, "idempotency_key" uuid not null, "adopted_by_user_id" uuid not null, "adopted_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_formula_adoptions_key" on "assist_formula_adoptions" ("tenant_id", "idempotency_key");

create unique index "uq_assist_formula_adoptions_round" on "assist_formula_adoptions" ("round_id");

create table "assist_formula_rounds" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "run_id" uuid not null, "generation" int4 not null, "source" text not null, "answer" jsonb not null, "verdict" jsonb null, "evaluation_error" varchar(63) null, "created_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assist_formula_rounds_run_generation" on "assist_formula_rounds" ("run_id", "generation");

alter table "assist_inputs" drop constraint "chk_assist_inputs_kind";

alter table "assist_inputs" add constraint "chk_assist_inputs_kind" check (((kind = ANY (ARRAY['text'::character varying, 'formula'::character varying])) AND (text IS NOT NULL) AND (bytes IS NULL)) OR ((kind = 'image'::text) AND (bytes IS NOT NULL) AND (media_type IS NOT NULL) AND (text IS NULL)));

alter table "assist_runs" add "function_id" uuid null, add "base_draft_revision" int4 null;

alter table "assist_runs" alter column "batch_id" drop not null;

create index "idx_assist_runs_function_created" on "assist_runs" ("tenant_id", "function_id", "created_at" DESC, "id" DESC) where function_id IS NOT NULL;

alter table "assist_runs" add constraint "chk_assist_runs_scope" check (((purpose = 'assessment-assist.item-proposal'::text) AND (batch_id IS NOT NULL) AND (function_id IS NULL) AND (base_draft_revision IS NULL)) OR ((purpose = 'assessment-assist.formula-candidate'::text) AND (batch_id IS NULL) AND (function_id IS NOT NULL) AND (base_draft_revision IS NOT NULL)));

alter table "assist_formula_rounds" add constraint "chk_assist_formula_rounds_tried" check ((verdict IS NULL) <> (evaluation_error IS NULL));
