-- rollout: expand
alter table "user_auth_bindings" add "credential_temporary" bool not null default false;
