-- rollout: expand
create table "check_choices" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "user_id" uuid not null, "choice" varchar(15) not null, "terms" text[] not null, "made_at" timestamptz(6) not null, primary key ("id"));

create index "idx_check_choices_person" on "check_choices" ("tenant_id", "batch_id", "user_id", "id" DESC);

create table "check_exchanges" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "check_id" uuid not null, "call_id" uuid not null, "step" varchar(31) not null, "prompt" varchar(63) not null, "asked" text not null, "pictures" text[] not null, "answered" text not null, "at" timestamptz(6) not null, primary key ("id"));

create index "idx_check_exchanges_at" on "check_exchanges" ("at");

create index "idx_check_exchanges_check" on "check_exchanges" ("tenant_id", "check_id", "at");

create table "check_policies" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "enabled" bool not null, "changed_at" timestamptz(6) not null, "changed_by" uuid not null, primary key ("id"));

create index "idx_check_policies_round" on "check_policies" ("tenant_id", "batch_id", "id" DESC);

create table "material_readings" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "attachment_id" uuid not null, "page" int4 not null, "prompt" varchar(63) not null, "reading" jsonb not null, "read_at" timestamptz(6) not null, primary key ("id"));

create index "idx_material_readings_read" on "material_readings" ("read_at");

create unique index "uq_material_readings_page" on "material_readings" ("tenant_id", "attachment_id", "page", "prompt");

create table "review_checks" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "batch_id" uuid not null, "entry_id" uuid not null, "instance_id" uuid not null, "subject_user_id" uuid not null, "state" varchar(15) not null, "material" varchar(64) not null, "basis" varchar(64) not null, "words" varchar(64) not null, "finding" jsonb not null, "reason" varchar(63) null, "started_at" timestamptz(6) not null, "finished_at" timestamptz(6) null, "set_aside_at" timestamptz(6) null, primary key ("id"));

create index "idx_review_checks_entry" on "review_checks" ("tenant_id", "entry_id", "id");

create index "idx_review_checks_person" on "review_checks" ("tenant_id", "batch_id", "subject_user_id") where set_aside_at IS NULL;

create index "idx_review_checks_started" on "review_checks" ("started_at");

create unique index "uq_review_checks_standing" on "review_checks" ("tenant_id", "instance_id") where set_aside_at IS NULL;

alter table "check_choices" add constraint "chk_check_choices_choice" check ("choice" in ('agreed', 'declined', 'withdrawn'));

alter table "review_checks" add constraint "chk_review_checks_state" check ("state" in ('working', 'ready', 'failed'));
