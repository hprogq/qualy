-- rollout: expand
create table "llm_tenant_confirmations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "kind" varchar(15) not null, "generation" int4 not null, "terms_version" varchar(31) not null, "locale" varchar(15) not null, "body" text not null, "body_digest" varchar(64) not null, "scope_digest" varchar(64) not null, "disclosure" jsonb not null, "confirmed_by_user_id" uuid not null, "confirmed_at" timestamptz(6) not null, "ended_at" timestamptz(6) null, "end_reason" varchar(15) null, primary key ("id"));

create index "idx_llm_tenant_confirmations_tenant_confirmed" on "llm_tenant_confirmations" ("tenant_id", "confirmed_at" DESC, "id" DESC);

create unique index "uq_llm_tenant_confirmations_open" on "llm_tenant_confirmations" ("tenant_id") where ended_at IS NULL;

alter table "llm_tenant_switches" add "scope_digest" varchar(64) null, add "confirmation_id" uuid null;

alter table "llm_tenant_confirmations" add constraint "chk_llm_tenant_confirmations_end" check (((ended_at IS NULL) = (end_reason IS NULL)) AND ((end_reason IS NULL) OR (end_reason = ANY (ARRAY['disabled'::character varying, 'superseded'::character varying]))));

alter table "llm_tenant_confirmations" add constraint "chk_llm_tenant_confirmations_kind" check ("kind" in ('enable', 'reconfirm', 'update'));
