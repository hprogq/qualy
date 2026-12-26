import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { db, instant, msOf, msOrNull } from '../db/sql.ts'
import { OVERDUE_REASON } from '../review/reasons.ts'
import type { Query } from '../review/rounds-db.ts'
import { JUDGED, WAITS_FROM } from '../review/walk.ts'
import { OFFICE_SOURCES } from '../round-claims/claims-db.ts'
import { membersIn, type MemberScope } from '../roster/table-db.ts'
import { AGAIN, type Again } from './kinds.ts'

// How the claims of a round were reviewed, counted from what the reviews
// themselves left behind: when each claim was handed in, passed or refused,
// how long each step had it, what one conclusion made of another, and why
// claims were refused.
//
// Only the claims of the people somebody may be told of, on questions that
// are still scored.

/** the people whose claims are counted: some of those on the roster, or these by name */
export type Whose =
  | { readonly on: MemberScope; readonly places: readonly string[] | null }
  | { readonly people: readonly string[] }

export interface Counted {
  readonly tenantId: string
  readonly batchId: string
  readonly whose: Whose
}

/** those people, and the questions still scored, for a statement to begin with */
const within = (k: Query, { tenantId, batchId, whose }: Counted): RawBuilder<unknown> => sql`
  theirs as materialized (${
    'people' in whose
      ? sql`select unnest(${[...whose.people]}::uuid[]) as person`
      : membersIn(k, whose.on, 'active')
          .select('bp.id as person')
          .$if(whose.places !== null, (query) =>
            query.where(sql<boolean>`bp.anchor_path = any(${whose.places}::ltree[])`),
          )
  }), scored as (
    select id as item from assessment_items
     where tenant_id = ${tenantId} and batch_id = ${batchId} and status = 'active')`

/** the reviews of their claims, each with whose it is and what it was about */
const reviews = ({ tenantId, batchId }: Counted): RawBuilder<unknown> => sql`
  rounds as materialized (
    select ri.*, e.item_id, e.participant_id, e.source = any(${[...OFFICE_SOURCES]}::text[]) as office
      from entries e
      join theirs on theirs.person = e.participant_id
      join scored on scored.item = e.item_id
      join review_instances ri on ri.tenant_id = e.tenant_id and ri.entry_id = e.id
     where e.tenant_id = ${tenantId} and e.batch_id = ${batchId})`

/** where a claim stands: with a reviewer or with its owner, or concluded one way or the other */
export const FLOW_KINDS = ['passed', 'refused', 'reviewing', 'waiting'] as const
export type FlowKind = (typeof FLOW_KINDS)[number]

/** how finely the time of a review is told, which every zone's hours are made of */
export const SLOT = 15 * 60_000

/** by how much more or fewer claims stand in a way from this slot of time on */
export interface FlowStep {
  readonly slot: number
  readonly kind: FlowKind
  readonly by: number
}

const kindOf = (status: RawBuilder<unknown>) => sql`case ${status}
  when 'approved' then 'passed' when 'rejected' then 'refused'
  when 'in_review' then 'reviewing' when 'needs_revision' then 'waiting' end`

/**
 * Every change of how many claims stand where, in the order of time.
 *
 * A claim moves as the round's own notes say it did. Three things those do
 * not say: that one is with its owner while they were asked for more; that a
 * concluded one is out again while it is contested or looked at once more;
 * and that something the office recorded, which nobody handed in, is only
 * ever here once somebody contests it.
 */
export const flowSteps = (counted: Counted) =>
  db
    .query((k) =>
      sql<FlowStep>`
        with ${within(k, counted)}, ${reviews(counted)}, told as (
          select c.recorded_at as at,
                 coalesce(c.state->>'status', '') as status,
                 coalesce(lag(c.state->>'status') over one, '') as was,
                 coalesce(c.state->>'source', lag(c.state->>'source') over one) as source,
                 coalesce(c.state->>'item', lag(c.state->>'item') over one)::uuid as item,
                 coalesce(c.state->>'participant', lag(c.state->>'participant') over one)::uuid as person
            from batch_state_changes c
           where c.tenant_id = ${counted.tenantId} and c.batch_id = ${counted.batchId}
             and c.kind = 'entry'
          window one as (partition by c.subject_id order by c.id)
        ), theirs_told as (
          select told.* from told join theirs using (person) join scored using (item)
           where told.status <> told.was and told.source <> all(${[...OFFICE_SOURCES]}::text[])
        ), contests as (
          select r.created_at, r.completed_at, r.office, r.outcome,
                 case when r.appealed_event_id is not null then 'refused'
                      when r.appealed_recognition_id is not null then 'passed'
                      when before.outcome = 'approved' then 'passed' else 'refused' end as stood
            from rounds r
            left join review_instances before
              on before.tenant_id = r.tenant_id and before.id = r.appealed_instance_id
           where r.origin in ('appeal', 'reopen')
        ), asks as (
          select a.created_at as asked,
                 coalesce(a.answered_at, a.cancelled_at,
                          case when a.status <> 'open' then r.completed_at end) as over
            from rounds r
            join review_supplement_requests a
              on a.tenant_id = r.tenant_id and a.review_instance_id = r.id
        ), moves (at, kind, by) as (
          select at, ${kindOf(sql`status`)}, 1 from theirs_told
          union all select at, ${kindOf(sql`was`)}, -1 from theirs_told
          union all select created_at, 'reviewing', 1 from contests
          union all select created_at, stood, -1 from contests where not office
          union all select completed_at, 'reviewing', -1 from contests where completed_at is not null
          union all select completed_at,
                           case when office then coalesce(${kindOf(sql`outcome`)}, stood) else stood end, 1
                      from contests where completed_at is not null
          union all select asked, 'waiting', 1 from asks
          union all select asked, 'reviewing', -1 from asks
          union all select over, 'waiting', -1 from asks where over is not null
          union all select over, 'reviewing', 1 from asks where over is not null
        )
        select floor(extract(epoch from at) * 1000 / ${SLOT}::float8)::int as slot, kind,
               sum(by)::int as by
          from moves
         where kind is not null
         group by 1, 2
        having sum(by) <> 0
         order by 1`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

/** a step of one version of a question's routes, by the number it is counted under */
export interface CountedStep {
  readonly revisionId: string
  readonly route: string
  readonly stageId: string
  readonly step: number
}

const steps = (counted: readonly CountedStep[]): RawBuilder<unknown> => sql`
  steps as materialized (
    select * from unnest(
      ${counted.map(({ revisionId }) => revisionId)}::uuid[],
      ${counted.map(({ route }) => route)}::text[],
      ${counted.map(({ stageId }) => stageId)}::text[],
      ${counted.map(({ step }) => step)}::int[]) as one (revision, route, stage, step))`

/** the versions of its questions' routes that the round's reviews went by */
export const routesTaken = (counted: Counted) =>
  db
    .query((k) =>
      sql<{ revisionId: string; reviewPolicy: unknown }>`
        with ${within(k, counted)}, ${reviews(counted)}
        select r.id as "revisionId", r.review_policy as "reviewPolicy"
          from assessment_item_revisions r
         where r.tenant_id = ${counted.tenantId}
           and r.id in (select policy_revision_id from rounds)`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

export interface StepTold {
  readonly step: number
  /** by which it was done with, in seconds each, of the ones it was the reviewers' own time */
  readonly took: readonly number[]
  readonly passed: number
  readonly refused: number
}

/**
 * How long each step had the claims it was done with, and what it said.
 *
 * From when the step became the one to act to when it had acted: what a claim
 * spent with its owner is not in it, and what the system ended because time
 * ran out is no step's doing.
 */
export const stepsTold = (counted: Counted, asked: readonly CountedStep[]) =>
  db
    .query((k) =>
      sql<StepTold>`
        with ${within(k, counted)}, ${reviews(counted)}, ${steps(asked)}, told as (
          select r.policy_revision_id as revision, ev.route, ev.stage_id as stage, ev.kind,
                 ev.reason_id, ev.created_at as at,
                 coalesce(lag(ev.created_at) over (
                   partition by ev.review_instance_id order by ev.created_at, ev.id),
                   r.created_at) as since
            from rounds r
            join review_events ev on ev.tenant_id = r.tenant_id and ev.review_instance_id = r.id
           where ev.kind = any(${[...WAITS_FROM]}::text[])
        )
        select steps.step,
               array_agg(round(extract(epoch from told.at - told.since))::int) as took,
               count(*) filter (where kind in ('approved', 'opinion-approved'))::int as passed,
               count(*) filter (where kind in ('rejected', 'opinion-rejected'))::int as refused
          from told join steps using (revision, route, stage)
         where told.kind = any(${[...JUDGED]}::text[])
           and told.reason_id is distinct from ${OVERDUE_REASON.id}
         group by 1`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

export interface StepPending {
  readonly step: number
  readonly many: number
  /** since when the first of them has waited there */
  readonly since: number
}

/** what waits at each step now; one that asked its owner for more waits for them, and not here */
export const stepsPending = (counted: Counted, asked: readonly CountedStep[]) =>
  db
    .query((k) =>
      sql<{ step: number; many: number; sinceMs: number }>`
        with ${within(k, counted)}, ${reviews(counted)}, ${steps(asked)}
        select steps.step, count(*)::int as many,
               (extract(epoch from min(coalesce(heard.at, r.created_at))) * 1000)::float8 as "sinceMs"
          from rounds r
          join steps on steps.revision = r.policy_revision_id
           and steps.route = r.current_route and steps.stage = r.current_stage_id
          left join lateral (
            select ev.created_at as at from review_events ev
             where ev.tenant_id = r.tenant_id and ev.review_instance_id = r.id
               and ev.kind = any(${[...WAITS_FROM]}::text[])
             order by ev.created_at desc limit 1) heard on true
         where r.state in ('active', 'blocked')
         group by 1`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map(({ step, many, sinceMs }): StepPending => ({ step, many, since: msOf(sinceMs) })),
      ),
    )

/** what one reviewer said at a step about the claims on one question */
export interface ReviewerTold {
  readonly userId: string
  readonly itemId: string
  readonly judged: number
  readonly passed: number
  /** in seconds, claim by claim */
  readonly took: readonly number[]
  /** where the people stand whose claims those were, each place once */
  readonly places: readonly string[]
}

/** everybody who judged at one step, a member of a sitting by their own vote */
export const reviewersTold = (counted: Counted, asked: readonly CountedStep[]) =>
  db
    .query((k) =>
      sql<ReviewerTold>`
        with ${within(k, counted)}, ${reviews(counted)}, ${steps(asked)}, told as (
          select r.id, r.policy_revision_id as revision, r.item_id, r.participant_id, ev.route,
                 ev.stage_id as stage, ev.kind, ev.actor_id, ev.created_at as at,
                 coalesce(lag(ev.created_at) over (
                   partition by ev.review_instance_id order by ev.created_at, ev.id),
                   r.created_at) as since
            from rounds r
            join review_events ev on ev.tenant_id = r.tenant_id and ev.review_instance_id = r.id
           where ev.kind = any(${[...WAITS_FROM]}::text[])
        ), acts as (
          select actor_id as who, item_id, participant_id,
                 kind in ('approved', 'opinion-approved') as passed, at - since as took
            from told join steps using (revision, route, stage)
           where actor_id is not null
             and kind in ('approved', 'rejected', 'opinion-approved', 'opinion-rejected')
          union all
          select v.voter_user_id, r.item_id, r.participant_id, v.decision = 'approve',
                 v.created_at - p.created_at
            from rounds r
            join review_panels p on p.tenant_id = r.tenant_id and p.review_instance_id = r.id
            join steps on steps.revision = r.policy_revision_id
             and steps.route = p.route and steps.stage = p.stage_id
            join review_votes v on v.tenant_id = p.tenant_id and v.panel_id = p.id
        )
        select acts.who as "userId", acts.item_id as "itemId", count(*)::int as judged,
               count(*) filter (where passed)::int as passed,
               array_agg(round(extract(epoch from took))::int) as took,
               array_agg(distinct bp.anchor_path::text) as places
          from acts
          join batch_participants bp
            on bp.tenant_id = ${counted.tenantId} and bp.id = acts.participant_id
         group by 1, 2`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

export interface AgainTold {
  readonly by: Again
  readonly many: number
  /** where it came to something else: the other way, or determined as something else */
  readonly other: number
}

/**
 * How often the very same claim was judged again, and came out otherwise: by
 * a later step of its review, by an appeal, by another look at it, or
 * determined anew. A claim changed and handed in again is another one.
 */
export const judgedAgain = (counted: Counted) =>
  db
    .query((k) =>
      sql<AgainTold>`
        with ${within(k, counted)}, ${reviews(counted)}, said as (
          select ev.kind in ('approved', 'opinion-approved') as passes, ev.recognition_hash as hash,
                 lag(ev.kind in ('approved', 'opinion-approved')) over one as passed,
                 lag(ev.recognition_hash) over one as hashed
            from rounds r
            join review_events ev on ev.tenant_id = r.tenant_id and ev.review_instance_id = r.id
           where r.origin in ('initial', 'reroute')
             and ev.kind in ('approved', 'rejected', 'opinion-approved', 'opinion-rejected')
          window one as (partition by ev.review_instance_id order by ev.created_at, ev.id)
        ), contested as (
          select r.origin, r.outcome = 'approved' as passes,
                 r.appealed_recognition_id is not null or before.outcome = 'approved' as passed,
                 made.values as made, had.values as had
            from rounds r
            left join review_instances before
              on before.tenant_id = r.tenant_id and before.id = r.appealed_instance_id
            left join lateral (
              select g.values from entry_recognitions g
               where g.tenant_id = r.tenant_id and g.review_instance_id = r.id
               order by g.created_at desc, g.id desc limit 1) made on true
            left join lateral (
              select g.values from entry_recognitions g
               where g.tenant_id = r.tenant_id
                 and (g.id = r.appealed_recognition_id or g.review_instance_id = r.appealed_instance_id)
               order by g.created_at desc, g.id desc limit 1) had on true
           where r.origin in ('appeal', 'reopen') and r.outcome in ('approved', 'rejected')
        )
        select 'later' as by, count(*)::int as many,
               count(*) filter (
                 where passes <> passed or (passes and hash is distinct from hashed))::int as other
          from said where passed is not null
        union all
        select origin, count(*)::int,
               count(*) filter (
                 where passes <> coalesce(passed, false)
                    or (passes and made is distinct from had))::int
          from contested group by origin
        union all
        select 'anew', count(*)::int, count(*)::int
          from entries e
          join theirs on theirs.person = e.participant_id
          join scored on scored.item = e.item_id
          join entry_events ev on ev.tenant_id = e.tenant_id and ev.entry_id = e.id
         where e.tenant_id = ${counted.tenantId} and e.batch_id = ${counted.batchId}
           and ev.kind in ('recognition-corrected', 'approval-revoked', 'rejection-overturned')`.execute(
        k,
      ),
    )
    .pipe(
      Effect.map(({ rows }) => {
        const told = new Map(rows.map((row) => [row.by, row]))
        return AGAIN.map((by): AgainTold => told.get(by) ?? { by, many: 0, other: 0 })
      }),
    )

export interface RefusedFor {
  readonly reasonId: string
  /** what it was last called where it was given */
  readonly words: string
  readonly many: number
}

/** why claims were refused, by what each reason is and not by what it is called; a sitting says each of its reasons once */
export const refusedFor = (counted: Counted) =>
  db
    .query((k) =>
      sql<RefusedFor>`
        with ${within(k, counted)}, ${reviews(counted)}, refused as (
          select ev.*
            from rounds r
            join review_events ev on ev.tenant_id = r.tenant_id and ev.review_instance_id = r.id
           where ev.kind = 'rejected'
        ), given as (
          select id, reason_id, reason, created_at from refused where reason_id is not null
          union all
          select distinct on (f.id, v.reason_id) f.id, v.reason_id, v.reason, f.created_at
            from refused f
            join review_panels p on p.tenant_id = f.tenant_id
             and p.review_instance_id = f.review_instance_id
             and p.route = f.route and p.stage_id = f.stage_id
            join review_votes v on v.tenant_id = p.tenant_id and v.panel_id = p.id
           where f.reason_id is null and v.decision = 'reject' and v.reason_id is not null
        )
        select reason_id as "reasonId",
               (array_agg(reason order by created_at desc))[1] as words, count(*)::int as many
          from given group by 1 order by 3 desc, 1`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

/** how the claims on a question stood, and how long one took from being handed in to being concluded */
export interface ItemClaims {
  readonly filed: number
  readonly passed: number
  readonly refused: number
  /** in seconds; null where none was concluded by a reviewer */
  readonly middle: number | null
}

/** a moment of the round, for its claims as they stood then; now where there is none */
type AsOf = { readonly at: number; readonly position: string } | null

/**
 * What stands of the claims of each question: what was handed in and not
 * taken back or given up, and what the office recorded.
 */
const standing = (counted: Counted, asOf: AsOf): RawBuilder<unknown> =>
  asOf === null
    ? sql`
      select e.item_id as item, e.status from entries e
        join theirs on theirs.person = e.participant_id
       where e.tenant_id = ${counted.tenantId} and e.batch_id = ${counted.batchId}
         and (e.status not in ('draft', 'voided') or (e.status = 'draft' and e.revise_by is not null))`
    : sql`
      select (state->>'item')::uuid as item, state->>'status' as status from (
        select distinct on (subject_id) state from batch_state_changes
         where tenant_id = ${counted.tenantId} and batch_id = ${counted.batchId} and kind = 'entry'
           and id <= ${asOf.position}::bigint
         order by subject_id, id desc) last
        join theirs on theirs.person = (state->>'participant')::uuid
       where state->>'status' not in ('draft', 'voided')`

const concluded = (asOf: AsOf): RawBuilder<unknown> => sql`
  concluded as (
    select item_id as item, extract(epoch from completed_at - handed)::float8 as took
      from (select r.*, min(r.created_at) over (partition by r.entry_id, r.revision_id) as handed
              from rounds r where r.origin in ('initial', 'reroute')) one
     where outcome in ('approved', 'rejected')
       ${asOf === null ? sql`` : sql`and completed_at <= ${instant(asOf.at)}`})`

export const itemClaims = (counted: Counted, asOf: AsOf) =>
  db
    .query((k) =>
      sql<ItemClaims & { readonly itemId: string }>`
        with ${within(k, counted)}, ${reviews(counted)}, ${concluded(asOf)}, times as (
          select item, percentile_cont(0.5) within group (order by took) as middle
            from concluded group by item
        ), stands as (
          select item, count(*)::int as filed,
                 count(*) filter (where status = 'approved')::int as passed,
                 count(*) filter (where status = 'rejected')::int as refused
            from (${standing(counted, asOf)}) one group by item
        )
        select stands.item as "itemId", filed, passed, refused, times.middle
          from stands left join times using (item)`.execute(k),
    )
    .pipe(
      Effect.map(
        ({ rows }) =>
          new Map(
            rows.map(({ itemId, middle, ...row }): [string, ItemClaims] => [
              itemId,
              { ...row, middle: msOrNull(middle) },
            ]),
          ),
      ),
    )

/** how long a claim took from being handed in to being concluded, half of them and nine in ten */
export const conclusionTimes = (counted: Counted) =>
  db
    .query((k) =>
      sql<{ middle: number | null; ninetieth: number | null }>`
        with ${within(k, counted)}, ${reviews(counted)}, ${concluded(null)}
        select percentile_cont(0.5) within group (order by took) as middle,
               percentile_cont(0.9) within group (order by took) as ninetieth
          from concluded`.execute(k),
    )
    .pipe(
      Effect.map(({ rows: [row] }) => ({
        middle: msOrNull(row?.middle),
        ninetieth: msOrNull(row?.ninetieth),
      })),
    )
