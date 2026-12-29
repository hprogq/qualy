-- rollout: expand
-- no release has these tables yet, so that nothing that serves while this runs reads them.
-- What a column was - the name of a row, another name of it, or neither - gives way to whether
-- it is one of those that tell the rows apart; another name is found by what stands in it.
update "dictionary_editions" set "columns" = (
  select coalesce(jsonb_agg((c.value - 'role')
      || jsonb_build_object('prime', coalesce(c.value ->> 'role' = 'name', false)) order by c.at), '[]'::jsonb)
  from jsonb_array_elements("columns") with ordinality as c(value, at)
);

alter table "dictionary_editions" add "label" varchar(100) null;

alter table "dictionary_imports" drop constraint "chk_dictionary_imports_applied_shape";

alter table "dictionary_imports" alter column "dictionary_id" drop not null;

alter table "dictionary_imports" add constraint "chk_dictionary_imports_applied_shape" check (((applied_at IS NULL) = (applied_to IS NULL)) AND ((applied_at IS NULL) = (tables IS NOT NULL)) AND ((applied_at IS NULL) OR (dictionary_id IS NOT NULL)));

alter table "dictionary_rows" add "offered" jsonb null;

alter table "dictionary_rows" alter column "position" type float8 using ("position"::float8);
