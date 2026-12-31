-- rollout: expand
alter table "assessment_item_revisions" add "parts" jsonb not null default '{}';

alter table "item_clauses" add "open" bool not null default false;
