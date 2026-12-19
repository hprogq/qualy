-- rollout: expand
create index "idx_llm_calls_settled" on "llm_calls" ("settled_at") where (status)::text <> 'reserved'::text;
