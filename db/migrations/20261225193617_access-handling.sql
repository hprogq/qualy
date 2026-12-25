-- rollout: maintenance
create table "batch_access_refusals" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "role_assignment_id" uuid not null, "subject_id" uuid not null, "permission_code" varchar(127) not null, "reason" text null, "created_at" timestamptz(6) not null default now(), "created_by" uuid null, primary key ("id"));

create unique index "uq_batch_access_refusals" on "batch_access_refusals" ("tenant_id", "batch_id", "role_assignment_id", "permission_code");

create table "role_permission_withdrawals" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "role_id" uuid not null, "permission_code" varchar(127) not null, "withdrawn_at" timestamptz(6) not null default now(), "withdrawn_by" uuid null, primary key ("id"));

create index "idx_role_permission_withdrawals_role" on "role_permission_withdrawals" ("tenant_id", "role_id", "permission_code", "withdrawn_at");

alter table "batch_access_source_permissions" add "accepted_by" uuid null, add "offered_later" bool not null default false, add "read_at" timestamptz(6) null, add "read_by" uuid null;

alter table "batch_access_sources" add "note" text null;

alter table "batch_state_changes" drop constraint "chk_batch_state_changes_kind";

alter table "batch_state_changes" add constraint "chk_batch_state_changes_kind" check ("kind" in ('round', 'stage', 'group', 'item', 'participant', 'entry', 'staff', 'denial', 'refusal'));

alter table "role_permissions" add "created_by" uuid null;

alter table "batch_access_refusals" add constraint "batch_access_refusals_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

alter table "batch_access_refusals" add constraint "fk_batch_access_refusals_batch" foreign key ("tenant_id", "batch_id") references "assessment_batches" ("tenant_id", "id") on update no action on delete cascade;

alter table "batch_access_refusals" add constraint "fk_batch_access_refusals_subject" foreign key ("tenant_id", "subject_id") references "users" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_permission_withdrawals" add constraint "fk_role_permission_withdrawals_role" foreign key ("tenant_id", "role_id") references "roles" ("tenant_id", "id") on update no action on delete cascade;

alter table "role_permission_withdrawals" add constraint "role_permission_withdrawals_tenant_id_tenants_id_fkey" foreign key ("tenant_id") references "tenants" ("id") on update no action on delete cascade;

-- qualy-baseline: @qualy/plugin-assessment db/baseline/0003_access_handling.sql 8b9d8d564366e63b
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

-- What a round had accepted of a role and the role had lost since counted for
-- nothing, and came back by itself if the role was given it again. It is lost
-- now (assessment-design §32.124 ③): each is written down as withdrawn, at the
-- moment of the upgrade because nobody noted when, and by nobody.
insert into role_permission_withdrawals (tenant_id, role_id, permission_code, withdrawn_at)
select distinct g.tenant_id, g.role_id, p.permission_code, now()
  from batch_access_source_permissions p
  join batch_access_sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
  join role_grants g on g.tenant_id = s.tenant_id and g.id = s.role_assignment_id
  join roles r on r.tenant_id = g.tenant_id and r.id = g.role_id
 where r.status <> 'active' or (r.permission_mode = 'explicit' and not exists (
   select 1 from role_permissions rp
     join permissions known on known.id = rp.permission_id
    where rp.tenant_id = r.tenant_id and rp.role_id = r.id and known.code = p.permission_code));
