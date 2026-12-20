-- rollout: expand
alter table "assessment_formula_draft_revisions" add "candidate_ref" varchar(128) null, add "candidate_edited" bool null;

alter table "assessment_formula_draft_revisions" add constraint "chk_assessment_formula_draft_revisions_candidate" check ((candidate_ref IS NULL) = (candidate_edited IS NULL));
