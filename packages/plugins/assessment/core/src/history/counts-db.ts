import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, instant, msOf } from '../db/sql.ts'
import type { Position } from './db.ts'
import type { Conclusion, RoundCounts } from './types.ts'

// How many of what a round had at a moment, from the notes of its changes:
// told without reading anybody's account, for whoever is choosing the moment.

/**
 * How many claims were being reviewed at each of these moments, given in
 * order. A claim begins and stops being reviewed as its notes say so; what
 * is asked for is the sum of those steps up to each moment.
 */
export const reviewingAt = (tenantId: string, batchId: string, moments: readonly number[]) =>
  db
    .query((k) =>
      sql<{ slot: number; by: number }>`
        with steps as (
          select c.recorded_at as at, coalesce(c.state->>'status', '') as status,
                 coalesce(lag(c.state->>'status') over (partition by c.subject_id order by c.id), '')
                   as was
            from batch_state_changes c
           where c.tenant_id = ${tenantId} and c.batch_id = ${batchId} and c.kind = 'entry'
        )
        select width_bucket(
                 -- a step at the very moment is part of it, and notes are kept to the microsecond
                 extract(epoch from at)::float8 - 0.0000005,
                 ${moments.map((at) => at / 1000)}::float8[]
               ) as slot,
               (count(*) filter (where status = 'in_review')
                 - count(*) filter (where was = 'in_review'))::int as by
          from steps
         where status <> was and 'in_review' in (status, was)
         group by 1`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) => {
        const by = new Map(rows.map((row) => [row.slot, row.by]))
        let many = 0
        return moments.map((_, slot) => (many += by.get(slot) ?? 0))
      }),
    )

/** what a publication as of this position would count, and what it would leave out */
export const countsAt = (tenantId: string, batchId: string, position: Position) =>
  db
    .query((k) =>
      sql<RoundCounts>`
        with people as (
          select distinct on (subject_id) subject_id, state from batch_state_changes
           where tenant_id = ${tenantId} and batch_id = ${batchId} and kind = 'participant'
             and id <= ${position}::bigint
           order by subject_id, id desc
        ), claims as (
          select distinct on (subject_id) state from batch_state_changes
           where tenant_id = ${tenantId} and batch_id = ${batchId} and kind = 'entry'
             and id <= ${position}::bigint
           order by subject_id, id desc
        ), theirs as (
          select c.state->>'status' as status from claims c
            join people p on p.subject_id = (c.state->>'participant')::uuid
             and p.state->>'status' = 'active'
        )
        select (select count(*)::int from people where state->>'status' = 'active') as people,
               count(*) filter (where status = 'approved')::int as counted,
               count(*) filter (where status = 'in_review')::int as reviewing,
               count(*) filter (where status in ('draft', 'needs_revision'))::int as unsent
          from theirs`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows[0]!))

/** how each of these claims was last concluded in a period, where it was */
export const conclusionsBetween = (
  tenantId: string,
  entryIds: readonly string[],
  after: number,
  until: number,
) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, Conclusion>())
    : db
        .query((k) =>
          k
            .selectFrom('ReviewInstance')
            .select(['entryId', 'origin', epoch('completed_at').as('endedMs')])
            .distinctOn('entryId')
            .where('tenantId', '=', tenantId)
            .where('entryId', '=', sql<string>`any(${[...entryIds]}::uuid[])`)
            .where('outcome', 'in', ['approved', 'rejected'])
            .where('completedAt', '>', instant(after))
            .where('completedAt', '<=', instant(until))
            .orderBy('entryId')
            .orderBy('completedAt', 'desc')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map(({ entryId, origin, endedMs }): [string, Conclusion] => [
                  entryId,
                  {
                    by: origin === 'appeal' || origin === 'reopen' ? origin : 'review',
                    at: msOf(endedMs),
                  },
                ]),
              ),
          ),
        )

/** how many conclusions somebody contested in a period */
export const contestedBetween = (
  tenantId: string,
  participantId: string,
  after: number,
  until: number,
) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as r')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'r.tenantId').onRef('e.id', '=', 'r.entryId'),
        )
        .select(sql<number>`count(*)::int`.as('many'))
        .where('r.tenantId', '=', tenantId)
        .where('e.participantId', '=', participantId)
        .where('r.origin', '=', 'appeal')
        .where('r.createdAt', '>=', instant(after))
        .where('r.createdAt', '<', instant(until))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => many))
