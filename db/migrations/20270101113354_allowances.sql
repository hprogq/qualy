-- rollout: expand
create table "tenant_allowances" ("tenant_id" uuid not null, "meter" varchar(63) not null, "held_by" varchar(15) not null, "amount" int8 null, "counts_from" timestamptz(6) null, "changed_at" timestamptz(6) not null, constraint "pk_tenant_allowances" primary key ("tenant_id", "meter", "held_by"));

alter table "tenant_allowances" add constraint "fk_tenant_allowances_tenant" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "tenant_allowances" add constraint "chk_tenant_allowances_amount" check ((amount IS NULL) OR (amount >= 0));

alter table "tenant_allowances" add constraint "chk_tenant_allowances_held_by" check ("held_by" in ('tenant', 'person'));

alter table "tenant_allowances" add constraint "chk_tenant_allowances_says_something" check ((amount IS NOT NULL) OR (counts_from IS NOT NULL));
