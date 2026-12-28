-- rollout: expand
create table "background_tasks" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "kind" varchar(63) not null, "subject" varchar(127) not null, "state" varchar(15) not null default 'waiting', "priority" int2 not null, "due_at" timestamptz(6) not null, "attempts" int4 not null default 0, "lease" int4 not null default 0, "lease_until" timestamptz(6) null, "reason" varchar(63) null, "created_at" timestamptz(6) not null, "started_at" timestamptz(6) null, "finished_at" timestamptz(6) null, primary key ("id"));

create index "idx_background_tasks_due" on "background_tasks" ("kind", "priority", "due_at", "id") where (state)::text = 'waiting'::text;

create index "idx_background_tasks_finished" on "background_tasks" ("finished_at") where finished_at IS NOT NULL;

create index "idx_background_tasks_running" on "background_tasks" ("kind", "subject") where (state)::text = 'running'::text;

create unique index "uq_background_tasks_waiting" on "background_tasks" ("kind", "subject") where (state)::text = 'waiting'::text;

alter table "background_tasks" add constraint "chk_background_tasks_finished" check ((state = ANY (ARRAY['done'::character varying, 'failed'::character varying])) = (finished_at IS NOT NULL));

alter table "background_tasks" add constraint "chk_background_tasks_lease" check ((state = 'running'::text) = (lease_until IS NOT NULL));

alter table "background_tasks" add constraint "chk_background_tasks_state" check ("state" in ('waiting', 'running', 'done', 'failed'));
