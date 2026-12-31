-- rollout: maintenance
-- destructive: approved
alter table "charters" drop column "open_original";

alter table "item_clauses" drop column "kept_over";

alter table "item_dictionaries" drop column "kept_over";
