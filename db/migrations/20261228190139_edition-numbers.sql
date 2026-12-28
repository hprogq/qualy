-- rollout: expand
-- a removed edition gives its number back: what was unique among all of them is so among those that stand
drop index "uq_charter_editions_number";

create unique index "uq_charter_editions_number" on "charter_editions" ("tenant_id", "charter_id", "number") where (state)::text <> 'dropped'::text;
