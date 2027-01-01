-- rollout: expand
create table "llm_person_exemptions" ("tenant_id" uuid not null, "user_id" uuid not null, "granted_at" timestamptz(6) not null, "granted_by" uuid not null, constraint "pk_llm_person_exemptions" primary key ("tenant_id", "user_id"));

alter table "llm_features" add "open_to_all" bool not null default false;
