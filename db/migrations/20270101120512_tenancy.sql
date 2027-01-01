-- rollout: expand
create table "tenant_operations" ("id" uuid not null default uuidv7(), "at" timestamptz(6) not null default now(), "tenant_id" uuid not null, "slug" varchar(63) not null, "command" varchar(31) not null, "details" text not null, "operator" varchar(255) not null, primary key ("id"));

create index "idx_tenant_operations_slug" on "tenant_operations" ("slug", "id");

alter table "tenant_operations" add constraint "chk_tenant_operations_operator_not_blank" check (btrim(operator) <> ''::text);
