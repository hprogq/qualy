-- rollout: expand
alter table "llm_calls" add "reserved_credit_micros" int8 not null default '0', add "credit_micros" int8 null;
