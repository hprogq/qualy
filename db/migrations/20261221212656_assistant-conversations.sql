-- rollout: expand
create table "assistant_conversations" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "owner_id" uuid not null, "title" text not null, "work_record" jsonb not null, "revision" int4 not null default 0, "last_active_at" timestamptz(6) not null default now(), "deleted_at" timestamptz(6) null, primary key ("id"));

create index "idx_assistant_history" on "assistant_conversations" ("tenant_id", "owner_id", "last_active_at" DESC, "id" DESC) where deleted_at IS NULL;

create index "idx_assistant_retention" on "assistant_conversations" ("last_active_at");

create unique index "uq_assistant_conversation" on "assistant_conversations" ("tenant_id", "id");

create table "assistant_messages" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "conversation_id" uuid not null, "turn_id" uuid not null, "sequence" int4 not null, "role" varchar(255) not null, "parts" jsonb not null, "artifact" jsonb null, "status" varchar(255) null, primary key ("id"));

create unique index "uq_assistant_sequence" on "assistant_messages" ("tenant_id", "conversation_id", "sequence");

create table "assistant_turns" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "conversation_id" uuid not null, "idempotency_key" uuid not null, "status" varchar(255) not null, "finished_at" timestamptz(6) null, "error_code" varchar(255) null, primary key ("id"));

create unique index "uq_assistant_active" on "assistant_turns" ("tenant_id", "conversation_id") where (status)::text = 'running'::text;

create unique index "uq_assistant_turn" on "assistant_turns" ("tenant_id", "conversation_id", "idempotency_key");

create unique index "uq_assistant_turn_id" on "assistant_turns" ("tenant_id", "conversation_id", "id");

alter table "assistant_messages" add constraint "fk_assistant_turn" foreign key ("tenant_id", "conversation_id", "turn_id") references "assistant_turns" ("tenant_id", "conversation_id", "id") on update no action on delete cascade;

alter table "assistant_turns" add constraint "fk_assistant_conversation" foreign key ("tenant_id", "conversation_id") references "assistant_conversations" ("tenant_id", "id") on update no action on delete cascade;
