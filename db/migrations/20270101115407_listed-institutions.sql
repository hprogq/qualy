-- rollout: expand
alter table "tenants" add "listed" bool not null default true;
