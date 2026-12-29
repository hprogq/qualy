-- rollout: expand
-- every row that was ever written there holds under the wider check as it did under the one before.
alter table "dictionary_imports" drop constraint "chk_dictionary_imports_applied_shape";

alter table "dictionary_imports" add "pages" jsonb null, add "reading" varchar(15) null, add "reason" varchar(63) null, add "pages_total" int4 null, add "pages_read" int4 not null default 0, add "org_node_id" uuid null;

alter table "dictionary_imports" add constraint "fk_dictionary_imports_unit" foreign key ("tenant_id", "org_node_id") references "org_nodes" ("tenant_id", "id") on update no action on delete cascade;

create index "idx_dictionary_imports_reading" on "dictionary_imports" ("tenant_id", "created_at") where (org_node_id IS NOT NULL) AND (reading IS NOT NULL);

alter table "dictionary_imports" add constraint "chk_dictionary_imports_reading" check ((reading IS NULL) OR ((tables IS NULL) AND ((reading = 'held'::text) OR ((reading = ANY (ARRAY['waiting'::character varying, 'reading'::character varying, 'unreadable'::character varying])) AND (org_node_id IS NOT NULL)))));

alter table "dictionary_imports" add constraint "chk_dictionary_imports_applied_shape" check (((applied_at IS NULL) = (applied_to IS NULL)) AND ((applied_at IS NULL) = ((tables IS NOT NULL) OR (reading IS NOT NULL))) AND ((applied_at IS NULL) OR (dictionary_id IS NOT NULL)));
