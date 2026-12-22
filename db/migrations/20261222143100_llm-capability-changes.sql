-- rollout: expand
create table "llm_changes" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "operation_id" uuid not null, "sequence" int4 not null, "kind" varchar(255) not null, "actor_id" uuid not null, "occurred_at" timestamptz(6) not null, "capabilities" jsonb not null, "fields" jsonb not null, "snapshot" jsonb null, "references" jsonb not null, primary key ("id"));

create unique index "idx_llm_changes_history" on "llm_changes" ("tenant_id", "occurred_at" DESC, "operation_id" DESC, "sequence");

alter table "llm_features" add "details" jsonb null;
