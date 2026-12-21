-- rollout: expand
alter table "assist_adoptions" add "base_revision" int4 null, add "item_revision_id" uuid null, add "submission_digest" varchar(64) null, add "created_meta" jsonb null;

create index "idx_assist_adoptions_item" on "assist_adoptions" ("tenant_id", "item_id");
