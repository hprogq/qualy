-- rollout: expand
create table "llm_calls" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "purpose" varchar(63) not null, "data_class" varchar(31) not null, "profile" varchar(63) not null, "run_ref" varchar(127) null, "status" varchar(31) not null default 'reserved', "reserved_cost_micros" int8 not null, "cost_micros" int8 null, "usage_known" bool not null default false, "input_tokens" int4 null, "cached_input_tokens" int4 null, "output_tokens" int4 null, "reasoning_tokens" int4 null, "error_code" varchar(63) null, "latency_ms" int4 null, "created_at" timestamptz(6) not null default now(), "settled_at" timestamptz(6) null, primary key ("id"));

create index "idx_llm_calls_reserved" on "llm_calls" ("created_at") where (status)::text = 'reserved'::text;

create index "idx_llm_calls_run" on "llm_calls" ("tenant_id", "run_ref") where run_ref IS NOT NULL;

create index "idx_llm_calls_tenant_created" on "llm_calls" ("tenant_id", "created_at");

create table "llm_tenant_switches" ("tenant_id" uuid not null, "enabled" bool not null, "generation" int4 not null default 0, "terms_version" varchar(31) null, "changed_at" timestamptz(6) not null default now(), "changed_by_user_id" uuid null, primary key ("tenant_id"));

alter table "llm_calls" add constraint "chk_llm_calls_data_class" check ("data_class" in ('synthetic', 'public', 'tenant_content', 'personal'));

alter table "llm_calls" add constraint "chk_llm_calls_reserved_cost" check (reserved_cost_micros >= 0);

alter table "llm_calls" add constraint "chk_llm_calls_settled" check (((status = 'reserved'::text) = (settled_at IS NULL)) AND ((status = 'reserved'::text) = (cost_micros IS NULL)));

alter table "llm_calls" add constraint "chk_llm_calls_status" check ("status" in ('reserved', 'succeeded', 'invalid_output', 'failed', 'unknown'));

alter table "llm_tenant_switches" add constraint "chk_llm_tenant_switches_generation" check (generation >= 0);

alter table "llm_tenant_switches" add constraint "chk_llm_tenant_switches_terms" check ((NOT enabled) OR (terms_version IS NOT NULL));
