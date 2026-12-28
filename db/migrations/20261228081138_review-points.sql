-- rollout: expand
create table "review_point_versions" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "point_id" uuid not null, "revision" int4 not null, "kind" varchar(15) not null, "text" varchar(1000) not null, "written_at" timestamptz(6) not null, "written_by" uuid not null, primary key ("id"));

create unique index "uq_review_point_versions_revision" on "review_point_versions" ("tenant_id", "point_id", "revision");

create table "review_points" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "item_id" uuid null, "kind" varchar(15) not null, "text" varchar(1000) not null, "position" int4 not null, "revision" int4 not null default 1, "updated_at" timestamptz(6) not null, "updated_by" uuid not null, "removed_at" timestamptz(6) null, "removed_by" uuid null, primary key ("id"));

CREATE INDEX idx_review_points_list ON public.review_points USING btree (tenant_id, batch_id, item_id, "position") WHERE (removed_at IS NULL);

create unique index "uq_review_points_tenant_id_id" on "review_points" ("tenant_id", "id");

alter table "review_point_versions" add constraint "fk_review_point_versions_point" foreign key ("tenant_id", "point_id") references "review_points" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_point_versions" add constraint "review_point_versions_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_points" add constraint "fk_review_points_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "review_points" add constraint "fk_review_points_item" foreign key ("tenant_id", "batch_id", "item_id") references "assessment_items" ("tenant_id", "batch_id", "id") on update no action on delete cascade;

alter table "review_points" add constraint "review_points_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "review_points" add constraint "chk_review_points_kind" check ("kind" in ('condition', 'method'));

alter table "review_points" add constraint "chk_review_points_removed_shape" check ((removed_at IS NULL) = (removed_by IS NULL));

alter table "review_points" add constraint "chk_review_points_revision" check (revision >= 1);

alter table "review_points" add constraint "chk_review_points_text_not_blank" check (btrim(text) <> ''::text);
