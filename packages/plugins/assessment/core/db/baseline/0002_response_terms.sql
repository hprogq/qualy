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
