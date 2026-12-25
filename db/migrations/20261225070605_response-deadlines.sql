-- rollout: maintenance
alter table "assessment_batches" add "response_days_min" int4 null, add "response_days_max" int4 null, add "response_days_preset" int4 null;

alter table "assessment_batches" add constraint "chk_assessment_batches_response_days" check ((num_nulls(response_days_min, response_days_max, response_days_preset) = 3) OR ((num_nulls(response_days_min, response_days_max, response_days_preset) = 0) AND (response_days_min >= 1) AND (response_days_min <= response_days_preset) AND (response_days_preset <= response_days_max)));

alter table "entries" add "revise_by" timestamptz(6) null;

create index "idx_entries_revise_by" on "entries" ("revise_by") where revise_by IS NOT NULL;

alter table "entries" add constraint "chk_entries_revise_by" check ((revise_by IS NULL) OR (status = 'needs_revision'::text) OR (status = 'draft'::text));

alter table "review_supplement_requests" drop constraint "chk_review_supplement_requests_lifecycle_shape";

alter table "review_supplement_requests" drop constraint "chk_review_supplement_requests_status";

alter table "review_supplement_requests" add "due_at" timestamptz(6) null;

create index "idx_review_supplement_requests_due" on "review_supplement_requests" ("due_at") where ((status)::text = 'open'::text) AND (due_at IS NOT NULL);

alter table "review_supplement_requests" add constraint "chk_review_supplement_requests_lifecycle_shape" check (((status = 'open'::text) AND (answered_at IS NULL) AND (cancelled_at IS NULL) AND (cancelled_by IS NULL)) OR ((status = 'answered'::text) AND (answered_at IS NOT NULL) AND (cancelled_at IS NULL) AND (cancelled_by IS NULL)) OR ((status = 'cancelled'::text) AND (cancelled_at IS NOT NULL) AND (cancelled_by IS NOT NULL) AND (answered_at IS NULL)) OR ((status = 'superseded'::text) AND (cancelled_at IS NOT NULL) AND (cancelled_by IS NULL) AND (answered_at IS NULL)) OR ((status = 'overdue'::text) AND (due_at IS NOT NULL) AND (answered_at IS NULL) AND (cancelled_at IS NULL) AND (cancelled_by IS NULL)));

alter table "review_supplement_requests" add constraint "chk_review_supplement_requests_status" check ("status" in ('open', 'answered', 'cancelled', 'superseded', 'overdue'));

-- qualy-baseline: @qualy/plugin-assessment db/baseline/0002_response_terms.sql 8dc616156af41fd6
-- What a round was at any moment takes in how long it gave people to answer
-- (assessment-design §32.120): whoever reads back what was changed about it
-- reads that from here too.
create or replace function assessment_state_of_round(r assessment_batches) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'name', r.name, 'description', r.description_md, 'range', r.material_range::text,
    'timezone', r.timezone, 'status', r.status, 'reviewReasons', r.review_reasons,
    'terms', case when r.response_days_min is not null then jsonb_build_object(
      'min', r.response_days_min, 'max', r.response_days_max, 'preset', r.response_days_preset) end)
$$;
