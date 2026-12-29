-- rollout: expand
alter table "check_policies" add "repeats" bool not null default false, add "repeat_rounds" uuid[] not null default '{}';

alter table "review_checks" add "beside" varchar(64) not null default '';
