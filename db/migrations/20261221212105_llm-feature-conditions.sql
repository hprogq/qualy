-- rollout: expand
create table "llm_feature_confirmations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "feature" varchar(63) not null, "kind" varchar(255) not null, "locale" varchar(255) not null, "body" text not null, "body_digest" varchar(64) not null, "disclosure" jsonb not null, "conditions" jsonb not null, "confirmed_by" uuid not null, "confirmed_at" timestamptz(6) not null, "ended_at" timestamptz(6) null, "end_reason" varchar(255) null, primary key ("id"));

create table "llm_features" ("tenant_id" uuid not null, "feature" varchar(63) not null, "enabled" bool not null, "conditions" jsonb not null, "confirmation_id" uuid null, "changed_at" timestamptz(6) not null, "changed_by" uuid not null, constraint "pk_llm_features" primary key ("tenant_id", "feature"));

create table "llm_user_notices" ("tenant_id" uuid not null, "feature" varchar(63) not null, "user_id" uuid not null, "conditions" jsonb not null, "seen_at" timestamptz(6) not null, constraint "pk_llm_user_notices" primary key ("tenant_id", "feature", "user_id"));
