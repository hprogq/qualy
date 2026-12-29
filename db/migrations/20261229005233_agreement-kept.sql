-- rollout: expand
alter table "agreement_answers" drop constraint "chk_agreement_answers_answer";

alter table "agreement_answers" add constraint "chk_agreement_answers_answer" check ("answer" in ('agreed', 'declined', 'kept'));
