-- What was decided about the staff of a round, and since when
-- (assessment-design §32.124): the notes say when each capability was
-- accepted, because one that was lost and offered again is accepted again;
-- what is not taken is noted like everything else that was decided.
create or replace function assessment_state_of_staff(r batch_access_sources) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'user', r.subject_id, 'assignment', r.role_assignment_id, 'origin', r.origin, 'note', r.note,
    'permissions', (select coalesce(jsonb_object_agg(p.permission_code, assessment_instant(p.created_at)), '{}')
                      from batch_access_source_permissions p
                     where p.tenant_id = r.tenant_id and p.source_id = r.id))
$$;

create or replace function assessment_state_of_refusal(r batch_access_refusals) returns jsonb language sql stable as $$
  select jsonb_build_object('user', r.subject_id, 'assignment', r.role_assignment_id,
    'permission', r.permission_code, 'reason', r.reason)
$$;

-- As in 0001, but for one thing: having read that a capability was lost is no
-- change of what somebody may do, so such a write notes nothing.
create or replace function assessment_note_change()
returns trigger language plpgsql as $$
declare
  state text := 'assessment_state_of_' || tg_argv[0];
  rows text := case tg_op when 'DELETE' then 'stale' else 'fresh' end;
  round text := case tg_table_name when 'assessment_batches' then 'r.id' else 'r.batch_id' end;
  changed text;
begin
  changed := case
    when tg_table_name in ('phase_item_scopes', 'phase_participant_scopes') then format(
      'select r.tenant_id, r.batch_id, r.id, %I(r) state from batch_phases r
        where r.id in (select phase_id from %I)', state, rows)
    when tg_table_name = 'batch_access_source_permissions' and tg_op = 'UPDATE' then format(
      'select r.tenant_id, r.batch_id, r.id, %I(r) state from batch_access_sources r
        where r.id in (select f.source_id from fresh f join stale o on o.id = f.id
                        where (f.permission_code, f.created_at) is distinct from (o.permission_code, o.created_at))',
      state)
    when tg_table_name = 'batch_access_source_permissions' then format(
      'select r.tenant_id, r.batch_id, r.id, %I(r) state from batch_access_sources r
        where r.id in (select source_id from %I)', state, rows)
    when tg_op = 'DELETE' then format(
      'select r.tenant_id, %s batch_id, r.id, null::jsonb state from stale r', round)
    when tg_op = 'UPDATE' then format(
      'select r.tenant_id, %1$s batch_id, r.id, %2$I(r) state
         from fresh r join stale o on o.id = r.id
        where %2$I(r) is distinct from %2$I(o)', round, state)
    else format(
      'select r.tenant_id, %s batch_id, r.id, %I(r) state from fresh r', round, state)
  end;
  execute format(
    'with changed as materialized (%s), operation as materialized (
       select one.batch_id, assessment_operation_time(one.batch_id) moment
         from (select distinct batch_id from changed) one)
     insert into batch_state_changes (tenant_id, batch_id, kind, subject_id, state, recorded_at, actor_id)
     select c.tenant_id, c.batch_id, $1, c.id, c.state, o.moment, $2
       from changed c join operation o using (batch_id)
      where o.moment is not null', changed)
    using tg_argv[0], nullif(current_setting('qualy.assessment_actor', true), '')::uuid;
  return null;
end;
$$;

create or replace trigger assessment_note_new after insert on batch_access_refusals
  referencing new table as fresh for each statement
  execute function assessment_note_change('refusal');
create or replace trigger assessment_note_changed after update on batch_access_refusals
  referencing old table as stale new table as fresh for each statement
  execute function assessment_note_change('refusal');
create or replace trigger assessment_note_gone after delete on batch_access_refusals
  referencing old table as stale for each statement
  execute function assessment_note_change('refusal');
