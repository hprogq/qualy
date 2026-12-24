-- What a round was at any moment since it was made.
--
-- Its settings, its stages, its questions and their sections, the people in it
-- and the claims they hold, and whoever works on it: each time one of these
-- changes, the database notes what it has become, in the statement that
-- changes it. The round at a moment is, for each of them, the last note up to
-- that moment.
--
-- Noted here rather than beside the writes, because there are some forty of
-- those and there will be more: one that forgot would only be found once
-- somebody asked for a moment and was given a round that never was.

-- One operation has one time, however many statements it takes: read once per
-- round and transaction, with the round's lock in hand, and never earlier than
-- the operation before it. now() will not do. It is when somebody began to
-- wait for that lock, so two operations can carry their times the other way
-- round than they were done, and the same moment would answer differently
-- before and after the later one is through.
create or replace function assessment_operation_time(round uuid)
returns timestamptz language plpgsql as $$
declare
  known jsonb := coalesce(nullif(current_setting('qualy.assessment_operation', true), ''), '{}')::jsonb;
  moment timestamptz;
begin
  if known ? round::text then
    return (known ->> round::text)::timestamptz;
  end if;
  perform 1 from assessment_batches where id = round for update;
  if not found then
    -- the round is being deleted, and its notes go with it
    return null;
  end if;
  moment := greatest(
    clock_timestamp(),
    (select max(recorded_at) from batch_state_changes c
       join assessment_batches b on b.tenant_id = c.tenant_id and b.id = c.batch_id
      where b.id = round));
  perform set_config('qualy.assessment_operation', (known || jsonb_build_object(round::text, moment))::text, true);
  return moment;
end;
$$;

-- An instant the same whoever writes it down: a session has a time zone.
create or replace function assessment_instant(moment timestamptz)
returns text language sql immutable as $$
  select to_char(moment at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;

-- What each of them consists of, as far as anything is ever worked out from
-- it. Counters, unread marks and who touched a row last are not part of it,
-- and changing only those is no change. Amounts are text, which a reader does
-- not round.
create or replace function assessment_state_of_round(r assessment_batches) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'name', r.name, 'description', r.description_md, 'range', r.material_range::text,
    'timezone', r.timezone, 'status', r.status, 'reviewReasons', r.review_reasons)
$$;

create or replace function assessment_state_of_stage(r batch_phases) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'order', r.ordinal, 'key', r.phase_key, 'name', r.display_name, 'description', r.description,
    'entryNote', r.entry_note, 'planned', assessment_instant(r.planned_entry_at),
    'entered', assessment_instant(r.actual_entry_at),
    'opens', r.permission_profile,
    'items', (select coalesce(jsonb_agg(s.item_id order by s.item_id), '[]')
                from phase_item_scopes s where s.tenant_id = r.tenant_id and s.phase_id = r.id),
    'people', (select coalesce(jsonb_agg(s.participant_id order by s.participant_id), '[]')
                 from phase_participant_scopes s where s.tenant_id = r.tenant_id and s.phase_id = r.id))
$$;

create or replace function assessment_state_of_group(r score_groups) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'parent', r.parent_group_id, 'name', r.name, 'cap', r.cap::text, 'floor', r.floor::text,
    'order', r.sort_order)
$$;

create or replace function assessment_state_of_item(r assessment_items) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', r.title, 'type', r.item_type, 'status', r.status, 'group', r.score_group_id,
    'revision', r.current_revision_id, 'most', r.max_entries, 'order', r.sort_order)
$$;

create or replace function assessment_state_of_participant(r batch_participants) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'user', r.user_id, 'type', r.user_type_id, 'status', r.status,
    'unit', r.assessment_anchor_node_id, 'path', r.anchor_path::text, 'lineage', r.anchor_lineage)
$$;

create or replace function assessment_state_of_entry(r entries) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'item', r.item_id, 'participant', r.participant_id, 'source', r.source, 'status', r.status,
    'revision', r.current_revision_id, 'submitted', r.last_submitted_revision_id,
    'recognition', r.current_recognition_id)
$$;

create or replace function assessment_state_of_staff(r batch_access_sources) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'user', r.subject_id, 'assignment', r.role_assignment_id, 'origin', r.origin,
    'permissions', (select coalesce(jsonb_agg(p.permission_code order by p.permission_code), '[]')
                      from batch_access_source_permissions p
                     where p.tenant_id = r.tenant_id and p.source_id = r.id))
$$;

create or replace function assessment_state_of_denial(r batch_access_denies) returns jsonb language sql stable as $$
  select jsonb_build_object('user', r.subject_id, 'permission', r.permission_code, 'reason', r.reason)
$$;

-- The trigger behind every one of them; its argument is what the notes call
-- the thing. A stage's allowances and a member of staff's permissions stand in
-- tables of their own, and a change there is a change of what they belong to.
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
    -- whoever holds the round says who they are (batch/db.ts); the clock and
    -- the sweeps are nobody
    using tg_argv[0], nullif(current_setting('qualy.assessment_actor', true), '')::uuid;
  return null;
end;
$$;

do $$
declare
  noted record;
begin
  for noted in
    select * from (values
      ('assessment_batches', 'round'),
      ('batch_phases', 'stage'),
      ('phase_item_scopes', 'stage'),
      ('phase_participant_scopes', 'stage'),
      ('score_groups', 'group'),
      ('assessment_items', 'item'),
      ('batch_participants', 'participant'),
      ('entries', 'entry'),
      ('batch_access_sources', 'staff'),
      ('batch_access_source_permissions', 'staff'),
      ('batch_access_denies', 'denial')
    ) v(name, kind)
  loop
    execute format('create or replace trigger assessment_note_new after insert on %I
      referencing new table as fresh for each statement
      execute function assessment_note_change(%L)', noted.name, noted.kind);
    execute format('create or replace trigger assessment_note_changed after update on %I
      referencing old table as stale new table as fresh for each statement
      execute function assessment_note_change(%L)', noted.name, noted.kind);
    execute format('create or replace trigger assessment_note_gone after delete on %I
      referencing old table as stale for each statement
      execute function assessment_note_change(%L)', noted.name, noted.kind);
  end loop;
end;
$$;

-- What was written down stays as it was written: a version of a question or of
-- a claim, what a claim was determined as, and the record of every act. Each is
-- only ever followed by another, so whatever names one of them - a review, a
-- publication, a note above - always finds the same thing.
create or replace function assessment_keep_history()
returns trigger language plpgsql as $$
begin
  -- a note goes only with its round, and a round can only be deleted while
  -- nothing has happened in it
  if tg_op = 'DELETE' then
    if not exists (select 1 from assessment_batches where id = old.batch_id) then
      return old;
    end if;
  end if;
  raise exception 'history is not rewritten: %', tg_table_name
    using errcode = '23514', constraint = 'chk_assessment_history_kept', table = tg_table_name;
end;
$$;

create or replace trigger assessment_keep_notes before delete on batch_state_changes
  for each row execute function assessment_keep_history();

do $$
declare
  kept text;
begin
  foreach kept in array array[
    'batch_state_changes',
    'assessment_item_revisions', 'entry_revisions', 'entry_revision_attachments', 'entry_recognitions',
    'batch_config_revisions', 'batch_lifecycle_events', 'batch_participant_events', 'phase_events',
    'entry_events', 'review_events', 'review_votes'
  ] loop
    execute format('create or replace trigger assessment_keep_history before update on %I
      for each row execute function assessment_keep_history()', kept);
  end loop;
end;
$$;
