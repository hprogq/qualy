-- rollout: expand
-- qualy-baseline: @qualy/plugin-assessment-basis db/baseline/0001_vector.sql 2d84996c2f3ee8c9
-- phase: pre-structure

-- Words that mean the same without saying the same are found by where a model
-- puts them among all others, and this extension brings the type for that and
-- the measure of how near two of them are.
--
-- Applied again to a database that has it already, so it says so.
create extension if not exists vector;

create table "charter_clauses" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "edition_id" uuid not null, "key" uuid not null default uuidv7(), "kind" varchar(15) not null, "position" int4 not null, "depth" int4 not null, "label" varchar(63) not null default '', "topic" varchar(255) not null default '', "topic_drafted" bool not null default false, "body" text not null default '', "read_body" text null, "read_label" varchar(63) null, "lines" text[] not null default '{}', "origin" varchar(15) not null default 'file', "sources" jsonb null, "gap" bool not null default false, "edited_at" timestamptz(6) null, "edited_by" uuid null, primary key ("id"));

CREATE INDEX idx_charter_clauses_order ON public.charter_clauses USING btree (tenant_id, edition_id, "position");

create unique index "uq_charter_clauses_key" on "charter_clauses" ("tenant_id", "edition_id", "key");

create unique index "uq_charter_clauses_tenant_id_id" on "charter_clauses" ("tenant_id", "id");

create table "charter_doubts" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "edition_id" uuid not null, "page" int4 not null, "line" varchar(31) not null, "before" varchar(31) not null, "after" varchar(31) not null, "readings" text[] not null, "position" int4 not null, "settled" varchar(2000) null, "settled_at" timestamptz(6) null, "settled_by" uuid null, primary key ("id"));

CREATE INDEX idx_charter_doubts_edition ON public.charter_doubts USING btree (tenant_id, edition_id, "position");

create table "charter_editions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "charter_id" uuid not null, "number" int4 not null, "state" varchar(15) not null, "reason" varchar(63) null, "attachment_id" uuid not null, "file_name" varchar(255) not null, "digest" varchar(64) null, "pages_total" int4 null, "pages_read" int4 not null default 0, "paged" bool null, "title" varchar(255) not null, "code" varchar(127) null, "issuer" varchar(255) null, "effective_on" date null, "summary" varchar(500) null, "drafted" text[] not null default '{}', "likely_of" uuid null, "likeness" varchar(15) null, "remarks" text[] not null default '{}', "dropped" jsonb not null default '[]', "tidying" varchar(15) null, "drafts" jsonb null, "reader" varchar(31) null, "revision" int4 not null default 1, "created_at" timestamptz(6) not null, "created_by" uuid not null, "updated_at" timestamptz(6) not null, "updated_by" uuid not null, "published_at" timestamptz(6) null, "published_by" uuid null, primary key ("id"));

create index "idx_charter_editions_digest" on "charter_editions" ("tenant_id", "digest") where digest IS NOT NULL;

create unique index "uq_charter_editions_number" on "charter_editions" ("tenant_id", "charter_id", "number");

create unique index "uq_charter_editions_tenant_id_id" on "charter_editions" ("tenant_id", "id");

create table "charter_exchanges" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "subject" uuid not null, "call_id" uuid not null, "step" varchar(31) not null, "prompt" varchar(63) not null, "asked" text not null, "pictures" text[] not null, "answered" text not null, "at" timestamptz(6) not null, primary key ("id"));

create index "idx_charter_exchanges_at" on "charter_exchanges" ("at");

create index "idx_charter_exchanges_subject" on "charter_exchanges" ("tenant_id", "subject", "at");

create table "charter_pages" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "edition_id" uuid not null, "number" int4 not null, "width" float4 null, "height" float4 null, "lines" jsonb not null, "seen" jsonb null, "unclear" bool not null default false, "confirmed_at" timestamptz(6) null, "confirmed_by" uuid null, primary key ("id"));

create unique index "uq_charter_pages_number" on "charter_pages" ("tenant_id", "edition_id", "number");

create table "charter_passages" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "edition_id" uuid not null, "clause_id" uuid not null, "words" text not null, "grams" text[] not null, "vector" vector(1024) null, "vector_by" varchar(63) null, primary key ("id"));

create index "idx_charter_passages_edition" on "charter_passages" ("tenant_id", "edition_id");

create index "idx_charter_passages_grams" on "charter_passages" using gin ("grams");

create table "charter_shares" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "charter_id" uuid not null, "org_node_id" uuid not null, "shared_at" timestamptz(6) not null, "shared_by" uuid not null, primary key ("id"));

create unique index "uq_charter_shares_unit" on "charter_shares" ("tenant_id", "charter_id", "org_node_id");

create table "charters" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "org_node_id" uuid not null, "current_edition_id" uuid null, "draft_edition_id" uuid null, "open_original" bool not null default false, "withdrawn_at" timestamptz(6) null, "withdrawn_by" uuid null, "created_at" timestamptz(6) not null, "created_by" uuid not null, "updated_at" timestamptz(6) not null, primary key ("id"));

create index "idx_charters_unit" on "charters" ("tenant_id", "org_node_id");

create unique index "uq_charters_tenant_id_id" on "charters" ("tenant_id", "id");

create table "item_clauses" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_id" uuid not null, "charter_id" uuid not null, "clause_id" uuid not null, "kept_over" uuid null, "position" int4 not null, "bound_at" timestamptz(6) not null, "bound_by" uuid not null, primary key ("id"));

create index "idx_item_clauses_charter" on "item_clauses" ("tenant_id", "charter_id");

CREATE INDEX idx_item_clauses_round ON public.item_clauses USING btree (tenant_id, batch_id, item_id, "position");

create unique index "uq_item_clauses_clause" on "item_clauses" ("tenant_id", "item_id", "clause_id");

alter table "charter_clauses" add constraint "charter_clauses_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_clauses" add constraint "fk_charter_clauses_edition" foreign key ("tenant_id", "edition_id") references "charter_editions" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_clauses" add constraint "chk_charter_clauses_depth" check ((depth >= 0) AND (depth <= 20));

alter table "charter_clauses" add constraint "chk_charter_clauses_kind" check ("kind" in ('section', 'clause'));

alter table "charter_clauses" add constraint "chk_charter_clauses_origin" check ("origin" in ('file', 'drafted', 'written'));

alter table "charter_doubts" add constraint "charter_doubts_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_doubts" add constraint "fk_charter_doubts_edition" foreign key ("tenant_id", "edition_id") references "charter_editions" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_doubts" add constraint "chk_charter_doubts_settled_shape" check ((settled IS NULL) = (settled_at IS NULL));

alter table "charter_editions" add constraint "charter_editions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_editions" add constraint "fk_charter_editions_attachment" foreign key ("tenant_id", "attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete restrict;

alter table "charter_editions" add constraint "fk_charter_editions_charter" foreign key ("tenant_id", "charter_id") references "charters" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_editions" add constraint "chk_charter_editions_drafts_shape" check ((drafts IS NOT NULL) = (NOT (tidying IS DISTINCT FROM 'drafted'::text)));

alter table "charter_editions" add constraint "chk_charter_editions_likeness" check (((likely_of IS NULL) AND (likeness IS NULL)) OR (likeness = ANY (ARRAY['same'::character varying, 'later'::character varying, 'refused'::character varying])));

alter table "charter_editions" add constraint "chk_charter_editions_number" check (number >= 1);

alter table "charter_editions" add constraint "chk_charter_editions_published_shape" check (((published_at IS NULL) = (published_by IS NULL)) AND ((published_at IS NOT NULL) OR (state <> ALL (ARRAY['published'::character varying, 'replaced'::character varying]))));

alter table "charter_editions" add constraint "chk_charter_editions_state" check ("state" in ('waiting', 'reading', 'locked', 'unreadable', 'proofreading', 'published', 'replaced', 'dropped'));

alter table "charter_editions" add constraint "chk_charter_editions_tidying" check ((tidying IS NULL) OR (tidying = ANY (ARRAY['proposed'::character varying, 'working'::character varying, 'drafted'::character varying, 'failed'::character varying, 'declined'::character varying, 'done'::character varying])));

alter table "charter_editions" add constraint "chk_charter_editions_title_not_blank" check (btrim(title) <> ''::text);

alter table "charter_pages" add constraint "charter_pages_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_pages" add constraint "fk_charter_pages_edition" foreign key ("tenant_id", "edition_id") references "charter_editions" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_passages" add constraint "charter_passages_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_passages" add constraint "fk_charter_passages_clause" foreign key ("tenant_id", "clause_id") references "charter_clauses" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_passages" add constraint "fk_charter_passages_edition" foreign key ("tenant_id", "edition_id") references "charter_editions" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_shares" add constraint "charter_shares_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_shares" add constraint "fk_charter_shares_charter" foreign key ("tenant_id", "charter_id") references "charters" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_shares" add constraint "fk_charter_shares_unit" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete cascade;

alter table "charters" add constraint "charters_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charters" add constraint "fk_charters_unit" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete restrict;

alter table "charters" add constraint "chk_charters_withdrawn_shape" check ((withdrawn_at IS NULL) = (withdrawn_by IS NULL));

alter table "item_clauses" add constraint "fk_item_clauses_charter" foreign key ("tenant_id", "charter_id") references "charters" ("tenant_id", "id") on update no action on delete restrict;

alter table "item_clauses" add constraint "fk_item_clauses_clause" foreign key ("tenant_id", "clause_id") references "charter_clauses" ("tenant_id", "id") on update no action on delete restrict;

alter table "item_clauses" add constraint "fk_item_clauses_item" foreign key ("tenant_id", "batch_id", "item_id") references "assessment_items" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "item_clauses" add constraint "item_clauses_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;
