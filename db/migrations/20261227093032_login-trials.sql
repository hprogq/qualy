-- rollout: maintenance
alter table "auth_flows" drop constraint "chk_auth_flows_bind";

alter table "auth_flows" drop constraint "chk_auth_flows_purpose";

alter table "auth_flows" add constraint "chk_auth_flows_owner" check ((purpose <> 'login'::text) = ((user_id IS NOT NULL) AND (session_id IS NOT NULL)));

alter table "auth_flows" add constraint "chk_auth_flows_purpose" check ("purpose" in ('login', 'bind', 'trial'));
