-- rollout: expand
create table "assistant_files" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "created_at" timestamptz(6) not null default now(), "conversation_id" uuid not null, "number" int4 not null, "attachment_id" uuid not null, primary key ("id"));

create index "idx_assistant_file_attachment" on "assistant_files" ("tenant_id", "attachment_id");

create unique index "uq_assistant_file" on "assistant_files" ("tenant_id", "conversation_id", "number");

alter table "llm_calls" add "user_id" uuid null;

alter table "storage_attachments" add "personal" bool not null default false, add "released_at" timestamptz(6) null;

create index "idx_storage_attachments_personal" on "storage_attachments" ("tenant_id", "owner_user_id", "created_at" DESC) where personal;

create index "idx_storage_attachments_released" on "storage_attachments" ("released_at") where released_at IS NOT NULL;

alter table "storage_attachments" add constraint "chk_storage_attachments_released" check ((released_at IS NULL) OR personal);

alter table "storage_upload_reservations" add "personal" bool not null default false;

alter table "assistant_files" add constraint "fk_assistant_file_attachment" foreign key ("tenant_id", "attachment_id") references "storage_attachments" ("tenant_id", "id") on update no action on delete cascade;

alter table "assistant_files" add constraint "fk_assistant_file_conversation" foreign key ("tenant_id", "conversation_id") references "assistant_conversations" ("tenant_id", "id") on update no action on delete cascade;
