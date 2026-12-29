-- rollout: expand
create table "agreement_answers" ("id" uuid not null default uuidv7(), "tenant_id" uuid not null, "user_id" uuid not null, "code" varchar(63) not null, "answer" varchar(15) not null, "conditions" text[] not null, "answered_at" timestamptz(6) not null, primary key ("id"));

create index "idx_agreement_answers_person" on "agreement_answers" ("tenant_id", "user_id", "code", "id" DESC);

alter table "agreement_answers" add constraint "chk_agreement_answers_answer" check ("answer" in ('agreed', 'declined'));
