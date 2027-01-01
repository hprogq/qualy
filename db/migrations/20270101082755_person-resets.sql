-- rollout: expand
create table "llm_person_resets" ("tenant_id" uuid not null, "user_id" uuid not null, "reset_at" timestamptz(6) not null, constraint "pk_llm_person_resets" primary key ("tenant_id", "user_id"));
