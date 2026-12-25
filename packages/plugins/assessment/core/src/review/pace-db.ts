import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, uuids } from '../db/sql.ts'
import { OVERDUE_REASON } from './reasons.ts'

/** how a step is told from every other: whose question, which route, which step */
export const paceKey = (itemId: string, route: string, stageId: string): string =>
  `${itemId}:${route}:${stageId}`

/** the latest of them are enough to say how long a step takes, and keep the read bounded */
const SAMPLE = 1000

/**
 * How long each step of these questions took, over the latest claims it was
 * done with, in milliseconds.
 *
 * From when the step became the one to act - the round began, the step before
 * it was done with, or whoever filed had answered - to when it was: time a
 * claim spent waiting on its owner is not the reviewers'. The window reads
 * the whole trail of each question's rounds, which an index on the claims'
 * question narrows, and hands back a bounded sample. What ran out of time
 * was ended by the system, and is no step's own pace.
 */
export const stepDurations = (tenantId: string, batchId: string, itemIds: readonly string[]) =>
  itemIds.length === 0
    ? Effect.succeed(new Map<string, readonly number[]>())
    : db
        .query((k) =>
          sql<{ itemId: string; route: string; stageId: string; took: number }>`
            with told as (
              select e.item_id, re.route, re.stage_id, re.kind, re.reason_id, re.created_at, re.id,
                     lag(re.created_at) over (
                       partition by re.review_instance_id order by re.created_at, re.id) as since
                from entries e
                join review_instances ri on ri.tenant_id = e.tenant_id and ri.entry_id = e.id
                join review_events re
                  on re.tenant_id = ri.tenant_id and re.review_instance_id = ri.id
               where e.tenant_id = ${tenantId} and e.batch_id = ${batchId}
                 and e.item_id = any(${uuids(itemIds)})
                 and re.kind in (
                   'submitted', 'appealed', 'reopened', 'rerouted', 'supplement-submitted',
                   'supplement-cancelled', 'supplement-requested', 'approved', 'rejected',
                   'escalated', 'opinion-approved', 'opinion-rejected')
            ), done as (
              select item_id, route, stage_id,
                     extract(epoch from created_at - since) * 1000 as took,
                     row_number() over (
                       partition by item_id, route, stage_id order by created_at desc, id) as place
                from told
               where since is not null and route is not null and stage_id is not null
                 and kind in (
                   'approved', 'rejected', 'escalated', 'opinion-approved', 'opinion-rejected')
                 and reason_id is distinct from ${OVERDUE_REASON.id}
            )
            select item_id as "itemId", route, stage_id as "stageId", took::float8 as took
              from done where place <= ${SAMPLE}`.execute(k),
        )
        .pipe(
          Effect.map(({ rows }) => {
            const taken = new Map<string, number[]>()
            for (const row of rows) {
              const key = paceKey(row.itemId, row.route, row.stageId)
              const held = taken.get(key)
              if (held === undefined) taken.set(key, [Number(row.took)])
              else held.push(Number(row.took))
            }
            return taken
          }),
        )
