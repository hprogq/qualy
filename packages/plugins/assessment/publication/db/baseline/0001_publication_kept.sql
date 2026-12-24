-- What was published stays as it was published.
--
-- A publication can be made again while it is a draft. Once an administrator
-- confirmed it, the copy of the round it holds is what people were shown and
-- appeal against: the moment, the round, every account. Its name, its notes,
-- who sees what of whom and when it closes may still be decided anew, and
-- every such decision stays on record beside it.
create or replace function assessment_publication_kept()
returns trigger language plpgsql as $$
declare
  confirmed boolean;
begin
  if tg_table_name = 'assessment_publications' then
    if tg_op = 'UPDATE' then
      if old.confirmed_at is null or new.confirmed_at is null
         or (new.batch_id, new.as_of, new.position, new.people, new.content_hash, new.round, new.confirmed_at)
            is not distinct from
            (old.batch_id, old.as_of, old.position, old.people, old.content_hash, old.round, old.confirmed_at) then
        return new;
      end if;
    elsif old.confirmed_at is null or not exists (select 1 from assessment_batches where id = old.batch_id) then
      return old;
    end if;
  elsif tg_op = 'DELETE' then
    -- the accounts go when a draft is made again or deleted, and what was
    -- decided about a publication only with the publication itself
    select confirmed_at is not null or tg_table_name = 'assessment_publication_events'
      into confirmed from assessment_publications where id = old.publication_id;
    if not coalesce(confirmed, false) then
      return old;
    end if;
  end if;
  raise exception 'what was published is not rewritten: %', tg_table_name
    using errcode = '23514', constraint = 'chk_assessment_publication_kept', table = tg_table_name;
end;
$$;

create or replace trigger assessment_publication_kept before update or delete on assessment_publications
  for each row execute function assessment_publication_kept();
create or replace trigger assessment_publication_kept before update or delete on assessment_publication_accounts
  for each row execute function assessment_publication_kept();
create or replace trigger assessment_publication_kept before update or delete on assessment_publication_events
  for each row execute function assessment_publication_kept();
