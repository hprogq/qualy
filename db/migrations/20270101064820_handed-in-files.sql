-- rollout: expand
create index "idx_storage_attachments_object" on "storage_attachments" ("backend", "storage_key");

drop index "uq_storage_attachments_object";
