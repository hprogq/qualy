-- rollout: expand
alter table "user_email_challenges" drop constraint "chk_user_email_challenges_purpose";

alter table "user_email_challenges" drop constraint "chk_user_email_challenges_target";

alter table "user_email_challenges" add constraint "chk_user_email_challenges_purpose" check ("purpose" in ('verify', 'reset', 'change', 'activate'));

alter table "user_email_challenges" add constraint "chk_user_email_challenges_target" check ((purpose = 'activate'::text) OR ((purpose = 'reset'::text) = (target_email IS NULL)));
