-- rollout: expand
create table "checked_findings" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "kind" varchar(16) not null, "finding" varchar(64) not null, "covers" uuid[] not null, "checked_by" uuid not null, "checked_at" timestamptz(6) not null default now(), primary key ("id"));

create unique index "uq_checked_findings_finding" on "checked_findings" ("tenant_id", "batch_id", "kind", "finding");

alter table "checked_findings" add constraint "checked_findings_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "checked_findings" add constraint "fk_checked_findings_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "checked_findings" add constraint "chk_checked_findings_finding" check (finding ~ '^[0-9a-f]{64}$'::text);

alter table "checked_findings" add constraint "chk_checked_findings_kind" check ("kind" in ('differ', 'again', 'files'));
