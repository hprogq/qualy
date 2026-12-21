-- rollout: expand
alter table "assist_runs" add "conversation_id" uuid null;

create index "idx_assist_runs_conversation" on "assist_runs" ("tenant_id", "conversation_id", "created_at") where conversation_id IS NOT NULL;
