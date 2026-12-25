-- rollout: maintenance

-- A reason a reviewer gives is told by an identity of its own, and no longer by
-- its words (assessment-design §32.122 ①). The release before this one reads
-- the lists of a round as words, so the two cannot serve side by side.
alter table "review_events" add "reason_id" varchar(63) null;

alter table "review_votes" add "reason_id" varchar(63) null;

-- What the reasons of each round come to. The product's own keep their place
-- and get their fixed identities, switched off where a round had taken them
-- out; the open one of each act is always on. Everything else a round offered,
-- or a reviewer had given there, is one of the round's own, and the ones it no
-- longer offered are kept switched off, because somebody used them.
create temporary table reasons_kept on commit drop as
with product (act, id, label, place) as (
  values
    ('reject', 'incomplete', '申报信息不完整', 1),
    ('reject', 'illegible', '证明材料无法清晰辨识', 2),
    ('reject', 'mismatch', '申报内容与证明材料不一致', 3),
    ('reject', 'insufficient', '现有材料不足以支持申报内容', 4),
    ('reject', 'unqualified', '不符合本项认定条件', 5),
    ('reject', 'out-of-range', '相关时间不在有效范围内', 6),
    ('reject', 'duplicate', '与已有申报重复', 7),
    ('reject', 'other', '其他原因', 8),
    ('escalate', 'authenticity', '材料真实性存疑', 1),
    ('escalate', 'disputed', '认定标准存在争议', 2),
    ('escalate', 'beyond-scope', '超出当前审核范围', 3),
    ('escalate', 'escalate-other', '其他原因', 4)
),
offered as (
  select b.id batch_id, act.name act, one.label, min(one.place) place
    from assessment_batches b
   cross join (values ('reject'), ('escalate')) act (name)
   cross join lateral jsonb_array_elements_text(coalesce(b.review_reasons -> act.name, '[]'))
     with ordinality one (label, place)
   group by b.id, act.name, one.label
),
given as (
  select e.batch_id, case re.kind when 'escalated' then 'escalate' else 'reject' end act, re.reason label
    from review_events re
    join review_instances ri on ri.tenant_id = re.tenant_id and ri.id = re.review_instance_id
    join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
   where re.reason is not null
  union
  select e.batch_id, 'reject', v.reason
    from review_votes v
    join review_panels pn on pn.tenant_id = v.tenant_id and pn.id = v.panel_id
    join review_instances ri on ri.tenant_id = pn.tenant_id and ri.id = pn.review_instance_id
    join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
   where v.reason is not null
)
select b.id batch_id, p.act, p.id, 'preset' kind, p.label, p.place,
       p.id in ('other', 'escalate-other')
         or not exists (select 1 from offered o where o.batch_id = b.id and o.act = p.act)
         or exists (select 1 from offered o
                     where o.batch_id = b.id and o.act = p.act and o.label = p.label) enabled
  from assessment_batches b cross join product p
union all
select own.batch_id, own.act, gen_random_uuid()::text, 'custom', own.label,
       100 + row_number() over (partition by own.batch_id, own.act order by own.place, own.label),
       own.offered
  from (select coalesce(o.batch_id, g.batch_id) batch_id, coalesce(o.act, g.act) act,
               coalesce(o.label, g.label) label, coalesce(o.place, 1000) place,
               o.batch_id is not null offered
          from offered o full join given g
            on g.batch_id = o.batch_id and g.act = o.act and g.label = o.label) own
 where not exists (select 1 from product p where p.act = own.act and p.label = own.label);

update assessment_batches b
   set review_reasons = jsonb_build_object(
         'reject', (select jsonb_agg(jsonb_build_object(
                             'id', r.id, 'kind', r.kind, 'label', r.label, 'enabled', r.enabled)
                             order by r.place)
                      from reasons_kept r where r.batch_id = b.id and r.act = 'reject'),
         'escalate', (select jsonb_agg(jsonb_build_object(
                               'id', r.id, 'kind', r.kind, 'label', r.label, 'enabled', r.enabled)
                               order by r.place)
                        from reasons_kept r where r.batch_id = b.id and r.act = 'escalate'));

-- What was said keeps its words; the identity is written beside them, once.
-- Those records refuse every change, so the refusal is lifted for this one.
alter table review_events disable trigger assessment_keep_history;

update review_events re
   set reason_id = r.id
  from review_instances ri, entries e, reasons_kept r
 where re.reason is not null
   and ri.tenant_id = re.tenant_id and ri.id = re.review_instance_id
   and e.tenant_id = ri.tenant_id and e.id = ri.entry_id
   and r.batch_id = e.batch_id and r.label = re.reason
   and r.act = case re.kind when 'escalated' then 'escalate' else 'reject' end;

alter table review_events enable trigger assessment_keep_history;

alter table review_votes disable trigger assessment_keep_history;

update review_votes v
   set reason_id = r.id
  from review_panels pn, review_instances ri, entries e, reasons_kept r
 where v.reason is not null
   and pn.tenant_id = v.tenant_id and pn.id = v.panel_id
   and ri.tenant_id = pn.tenant_id and ri.id = pn.review_instance_id
   and e.tenant_id = ri.tenant_id and e.id = ri.entry_id
   and r.batch_id = e.batch_id and r.label = v.reason and r.act = 'reject';

alter table review_votes enable trigger assessment_keep_history;
