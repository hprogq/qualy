-- rollout: expand
alter table "charter_clauses" add "path" varchar(255) not null default '', add "seat" int4 null;
