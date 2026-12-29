-- rollout: expand
-- no release has these tables yet, so that nothing that serves while this runs reads them.
create table "charter_pictures" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "attachment_id" uuid not null, "number" int4 not null, "picture_id" uuid not null, "drawn_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_charter_pictures_page" on "charter_pictures" ("tenant_id", "attachment_id", "number");

create unique index "uq_charter_pictures_picture" on "charter_pictures" ("tenant_id", "picture_id");

alter table "charter_clauses" add "whole" text not null default '', add "above" text not null default '';

alter table "charter_editions" add "label" varchar(100) null;

alter table "charter_pictures" add constraint "charter_pictures_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "charter_pictures" add constraint "fk_charter_pictures_attachment" foreign key ("tenant_id", "attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete cascade;

alter table "charter_pictures" add constraint "fk_charter_pictures_picture" foreign key ("tenant_id", "picture_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete restrict;

alter table "charter_pictures" add constraint "chk_charter_pictures_number" check (number >= 1);

-- A clause of an edition that was published before this has everything that stands under it in
-- its own words already.
update "charter_clauses" set "whole" = "body"
where "kind" = 'clause' and "edition_id" in (
  select "id" from "charter_editions" where "state" in ('published', 'replaced')
);
