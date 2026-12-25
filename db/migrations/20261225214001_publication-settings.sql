-- rollout: maintenance
create table "assessment_publication_views" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "publication_id" uuid not null, "participant_id" uuid not null, "seen_at" timestamptz(6) not null, primary key ("id"));

create unique index "uq_assessment_publication_views_participant" on "assessment_publication_views" ("tenant_id", "publication_id", "participant_id");

alter table "assessment_publication_views" add constraint "assessment_publication_views_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "assessment_publication_views" add constraint "fk_assessment_publication_views_account" foreign key ("tenant_id", "publication_id", "participant_id") references "assessment_publication_accounts" ("tenant_id", "publication_id", "participant_id") on update no action on delete cascade;

-- qualy-baseline: @qualy/plugin-assessment-publication db/baseline/0002_publication_views.sql 304ff06c9a21d9f3
-- When somebody first saw what was published of them stays as it was noted.
--
-- It is what a dispute is settled by, so it is written once and neither moved
-- nor taken back; it goes with the publication, which once it was seen goes
-- only with its round. The guard is the one the copy has (0001).
create or replace trigger assessment_publication_kept before update or delete on assessment_publication_views
  for each row execute function assessment_publication_kept();

-- What a publication shows of whom is told in more detail from now on: places
-- in as many kinds of unit as one likes instead of in one, what the list of
-- people is in the order of, and whether it says their numbers. What was
-- decided before means what it did: a place in one kind of unit, or in the
-- whole round, and a list in the order of places where there were any.
create function pg_temp.audience_told(was jsonb) returns jsonb language sql immutable as $$
  select case when was ? 'rankWithin' then
    (was - 'rankWithin') || jsonb_build_object(
      'ranks', case when (was->>'ranks')::boolean
        then jsonb_build_array(coalesce(was->>'rankWithin', 'round')) else '[]'::jsonb end,
      'order', case when (was->>'ranks')::boolean then 'rank' else 'name' end,
      'numbers', false)
    else was end
$$;

update assessment_publications set audience = pg_temp.audience_told(audience);

-- the record of decisions is in the same words; it is reworded and not rewritten
alter table assessment_publication_events disable trigger assessment_publication_kept;
update assessment_publication_events
   set details = jsonb_set(details, '{audience}',
     case when details->'audience' ? 'from'
       then jsonb_build_object(
         'from', pg_temp.audience_told(details->'audience'->'from'),
         'to', pg_temp.audience_told(details->'audience'->'to'))
       else pg_temp.audience_told(details->'audience') end)
 where details ? 'audience';
alter table assessment_publication_events enable trigger assessment_publication_kept;
