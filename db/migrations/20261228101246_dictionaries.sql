-- rollout: expand
create table "dictionaries" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "org_node_id" uuid not null, "name" varchar(255) not null, "current_edition_id" uuid null, "draft_edition_id" uuid null, "withdrawn_at" timestamptz(6) null, "withdrawn_by" uuid null, "created_at" timestamptz(6) not null, "created_by" uuid not null, "updated_at" timestamptz(6) not null, "updated_by" uuid not null, primary key ("id"));

create index "idx_dictionaries_unit" on "dictionaries" ("tenant_id", "org_node_id");

create unique index "uq_dictionaries_tenant_id_id" on "dictionaries" ("tenant_id", "id");

create table "dictionary_editions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "dictionary_id" uuid not null, "number" int4 not null, "state" varchar(15) not null, "name" varchar(255) not null, "columns" jsonb not null, "rows" int4 not null default 0, "repeated" int4 not null default 0, "changes" int4 not null default 0, "revision" int4 not null default 1, "created_at" timestamptz(6) not null, "created_by" uuid not null, "updated_at" timestamptz(6) not null, "updated_by" uuid not null, "published_at" timestamptz(6) null, "published_by" uuid null, primary key ("id"));

create unique index "uq_dictionary_editions_number" on "dictionary_editions" ("tenant_id", "dictionary_id", "number");

create unique index "uq_dictionary_editions_tenant_id_id" on "dictionary_editions" ("tenant_id", "id");

create table "dictionary_imports" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "dictionary_id" uuid not null, "attachment_id" uuid not null, "file_name" varchar(255) not null, "tables" jsonb null, "created_at" timestamptz(6) not null, "created_by" uuid not null, "applied_to" int4 null, "applied_at" timestamptz(6) null, primary key ("id"));

create index "idx_dictionary_imports_attachment" on "dictionary_imports" ("tenant_id", "attachment_id");

create index "idx_dictionary_imports_dictionary" on "dictionary_imports" ("tenant_id", "dictionary_id", "created_at");

create table "dictionary_rows" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "dictionary_id" uuid not null, "key" uuid not null, "since" int4 not null, "until" int4 null, "position" int4 not null, "cells" jsonb not null, "revision" int4 not null default 1, "changed_at" timestamptz(6) not null, "changed_by" uuid not null, primary key ("id"));

CREATE INDEX idx_dictionary_rows_order ON public.dictionary_rows USING btree (tenant_id, dictionary_id, "position");

create unique index "uq_dictionary_rows_since" on "dictionary_rows" ("tenant_id", "dictionary_id", "key", "since");

create unique index "uq_dictionary_rows_standing" on "dictionary_rows" ("tenant_id", "dictionary_id", "key") where until IS NULL;

create table "dictionary_shares" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "dictionary_id" uuid not null, "org_node_id" uuid not null, "shared_at" timestamptz(6) not null, "shared_by" uuid not null, primary key ("id"));

create unique index "uq_dictionary_shares_unit" on "dictionary_shares" ("tenant_id", "dictionary_id", "org_node_id");

create table "item_dictionaries" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_id" uuid not null, "dictionary_id" uuid not null, "edition_id" uuid not null, "kept_over" uuid null, "position" int4 not null, "bound_at" timestamptz(6) not null, "bound_by" uuid not null, primary key ("id"));

create index "idx_item_dictionaries_dictionary" on "item_dictionaries" ("tenant_id", "dictionary_id");

CREATE INDEX idx_item_dictionaries_round ON public.item_dictionaries USING btree (tenant_id, batch_id, item_id, "position");

create unique index "uq_item_dictionaries_dictionary" on "item_dictionaries" ("tenant_id", "item_id", "dictionary_id");

alter table "dictionaries" add constraint "dictionaries_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "dictionaries" add constraint "fk_dictionaries_unit" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete restrict;

alter table "dictionaries" add constraint "chk_dictionaries_name_not_blank" check (btrim(name) <> ''::text);

alter table "dictionaries" add constraint "chk_dictionaries_withdrawn_shape" check ((withdrawn_at IS NULL) = (withdrawn_by IS NULL));

alter table "dictionary_editions" add constraint "dictionary_editions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "dictionary_editions" add constraint "fk_dictionary_editions_dictionary" foreign key ("tenant_id", "dictionary_id") references "dictionaries" ("tenant_id", "id") on update no action on delete cascade;

alter table "dictionary_editions" add constraint "chk_dictionary_editions_number" check (number >= 1);

alter table "dictionary_editions" add constraint "chk_dictionary_editions_published_shape" check (((published_at IS NULL) = (published_by IS NULL)) AND ((published_at IS NULL) = (state = 'draft'::text)));

alter table "dictionary_editions" add constraint "chk_dictionary_editions_state" check ("state" in ('draft', 'published', 'replaced'));

alter table "dictionary_imports" add constraint "dictionary_imports_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "dictionary_imports" add constraint "fk_dictionary_imports_attachment" foreign key ("tenant_id", "attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete cascade;

alter table "dictionary_imports" add constraint "fk_dictionary_imports_dictionary" foreign key ("tenant_id", "dictionary_id") references "dictionaries" ("tenant_id", "id") on update no action on delete cascade;

alter table "dictionary_imports" add constraint "chk_dictionary_imports_applied_shape" check (((applied_at IS NULL) = (applied_to IS NULL)) AND ((applied_at IS NULL) = (tables IS NOT NULL)));

alter table "dictionary_rows" add constraint "dictionary_rows_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "dictionary_rows" add constraint "fk_dictionary_rows_dictionary" foreign key ("tenant_id", "dictionary_id") references "dictionaries" ("tenant_id", "id") on update no action on delete cascade;

alter table "dictionary_rows" add constraint "chk_dictionary_rows_stands" check ((since >= 1) AND ((until IS NULL) OR (until > since)));

alter table "dictionary_shares" add constraint "dictionary_shares_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "dictionary_shares" add constraint "fk_dictionary_shares_dictionary" foreign key ("tenant_id", "dictionary_id") references "dictionaries" ("tenant_id", "id") on update no action on delete cascade;

alter table "dictionary_shares" add constraint "fk_dictionary_shares_unit" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete cascade;

alter table "item_dictionaries" add constraint "fk_item_dictionaries_dictionary" foreign key ("tenant_id", "dictionary_id") references "dictionaries" ("tenant_id", "id") on update no action on delete restrict;

alter table "item_dictionaries" add constraint "fk_item_dictionaries_edition" foreign key ("tenant_id", "edition_id") references "dictionary_editions" ("tenant_id", "id") on update no action on delete restrict;

alter table "item_dictionaries" add constraint "fk_item_dictionaries_item" foreign key ("tenant_id", "batch_id", "item_id") references "assessment_items" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "item_dictionaries" add constraint "item_dictionaries_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;
