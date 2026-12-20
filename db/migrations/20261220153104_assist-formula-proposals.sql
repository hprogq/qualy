-- rollout: expand
create table "assist_formula_proposals" ("run_id" uuid not null, "tenant_id" uuid not null, "proposal" jsonb not null, "created_at" timestamptz(6) not null, primary key ("run_id"));
