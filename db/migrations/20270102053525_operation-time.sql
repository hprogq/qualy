-- rollout: expand
-- qualy-baseline: @qualy/plugin-assessment db/baseline/0004_operation_time.sql 1ea253af07cca9b9
-- When an act upon a round happened, found without reading every note of it.
--
-- As 0001 says it: one act has one time, and no time comes before the last one
-- written down. Joined to its notes, the last time was looked for among all of
-- them, at every write; it is the last entry of an index.
create or replace function assessment_operation_time(round uuid)
returns timestamptz language plpgsql as $$
declare
  known jsonb := coalesce(nullif(current_setting('qualy.assessment_operation', true), ''), '{}')::jsonb;
  tenant uuid;
  moment timestamptz;
begin
  if known ? round::text then
    return (known ->> round::text)::timestamptz;
  end if;
  select b.tenant_id into tenant from assessment_batches b where b.id = round for update;
  if not found then
    -- the round is being deleted, and its notes go with it
    return null;
  end if;
  moment := greatest(
    clock_timestamp(),
    (select c.recorded_at from batch_state_changes c
      where c.tenant_id = tenant and c.batch_id = round
      order by c.recorded_at desc limit 1));
  perform set_config('qualy.assessment_operation', (known || jsonb_build_object(round::text, moment))::text, true);
  return moment;
end;
$$;
