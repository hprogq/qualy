-- rollout: maintenance
alter table "tenants" add constraint "tenants_name_key" unique ("name");
