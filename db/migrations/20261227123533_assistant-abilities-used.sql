-- rollout: expand
alter table "assistant_turns" add "abilities" jsonb not null default '[]';
