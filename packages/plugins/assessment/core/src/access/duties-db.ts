import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, msOf, uuids } from '../db/sql.ts'
import { readEntryChannels } from '../item/channels.ts'
import { policyModeOf, type PolicyStage, readPolicy } from '../review/policy.ts'
import { JUDGED, WAITS_FROM } from '../review/walk.ts'
import type { DutyUnit, Step, Waiting } from './duties.ts'

// The steps of review a round has, the units they stand in, and the claims
// waiting at each.

/** a step as an address can carry it: a path segment has no room for every id it is made of */
const keyOf = (nodeTypeId: string | null, roleIds: readonly string[]) =>
  createHash('sha256')
    .update([nodeTypeId ?? '', ...roleIds.toSorted()].join('/'))
    .digest('hex')
    .slice(0, 16)

/** two steps that ask the same people at the same kind of unit are one, whatever they are called */
const stepOf = ({ selector }: PolicyStage): Omit<Step, 'labels'> =>
  selector.kind === 'roleAt'
    ? {
        key: keyOf(selector.nodeTypeId, selector.roleIds),
        nodeTypeId: selector.nodeTypeId,
        roleIds: selector.roleIds,
      }
    : { key: keyOf(null, [selector.roleId]), nodeTypeId: null, roleIds: [selector.roleId] }

/**
 * Every step somebody's claim can come to, by the questions as they are asked
 * now: on the ordinary route where participants file, and on the other one
 * wherever there can be a claim at all.
 */
export const reviewSteps = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem as i')
        .innerJoin('AssessmentItemRevision as r', (join) =>
          join.onRef('r.tenantId', '=', 'i.tenantId').onRef('r.id', '=', 'i.currentRevisionId'),
        )
        .select(['r.reviewPolicy', 'r.entryChannels'])
        .where('i.tenantId', '=', tenantId)
        .where('i.batchId', '=', batchId)
        .where('i.status', '=', 'active')
        .orderBy('i.sortOrder')
        .orderBy('i.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const steps = new Map<string, Omit<Step, 'labels'> & { labels: string[] }>()
        const add = (stage: PolicyStage) => {
          const step = stepOf(stage)
          const known = steps.get(step.key) ?? { ...step, labels: [] }
          const label = (stage.label ?? '').trim()
          if (label !== '' && !known.labels.includes(label)) known.labels.push(label)
          steps.set(step.key, known)
        }
        for (const half of ['normal', 'escalation'] as const) {
          for (const { reviewPolicy, entryChannels } of rows) {
            if (reviewPolicy === null || policyModeOf(reviewPolicy) === 'none') continue
            const channels = readEntryChannels(entryChannels)
            if (channels.length === 0 || (half === 'normal' && !channels.includes('participant'))) {
              continue
            }
            for (const stage of readPolicy(reviewPolicy)[half]) add(stage)
          }
        }
        return [...steps.values()] satisfies readonly Step[]
      }),
    )

/** the units people of the round belong to, as it was fixed when they came on its roster */
export const dutyUnits = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      sql<{ id: string; node_type_id: string; people: number }>`
        select (step->>'nodeId')::uuid id, step->>'nodeTypeId' node_type_id, count(*)::int people
          from batch_participants bp
         cross join lateral jsonb_array_elements(bp.anchor_lineage) step
         where bp.tenant_id = ${tenantId} and bp.batch_id = ${batchId} and bp.status = 'active'
         group by 1, 2`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): DutyUnit => ({
          id: row.id,
          nodeTypeId: row.node_type_id,
          people: row.people,
        })),
      ),
    )

/** the claims that wait to be judged, by where they wait and for whom, stopped ones included */
export const waitingClaims = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      sql<{ node_id: string | null; role_ids: readonly string[]; many: number; since: unknown }>`
        select ri.current_node_id node_id, ri.current_role_ids role_ids, count(*)::int many,
               (extract(epoch from min(coalesce(
                 (select max(re.created_at) from review_events re
                   where re.tenant_id = ri.tenant_id and re.review_instance_id = ri.id
                     and re.kind = any(${[...WAITS_FROM]}::text[])),
                 ri.created_at))) * 1000)::float8 since
          from review_instances ri
          join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
         where ri.tenant_id = ${tenantId} and e.batch_id = ${batchId}
           and ri.state in ('active', 'blocked')
         group by 1, 2`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): Waiting => ({
          nodeId: row.node_id,
          roleIds: row.role_ids,
          many: row.many,
          since: msOf(row.since),
        })),
      ),
    )

/** how many claims of the round each of these people judged, and when they last did */
export const judgedBy = (tenantId: string, batchId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed(new Map<string, { readonly many: number; readonly last: number }>())
    : db
        .query((k) =>
          sql<{ user_id: string; many: number; last: unknown }>`
            select re.actor_id user_id, count(distinct ri.entry_id)::int many,
                   (extract(epoch from max(re.created_at)) * 1000)::float8 last
              from review_events re
              join review_instances ri
                on ri.tenant_id = re.tenant_id and ri.id = re.review_instance_id
              join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
             where re.tenant_id = ${tenantId} and e.batch_id = ${batchId}
               and re.kind = any(${[...JUDGED]}::text[])
               and re.actor_id = any(${uuids(userIds)})
             group by re.actor_id`.execute(k),
        )
        .pipe(
          Effect.map(
            ({ rows }) =>
              new Map(rows.map((row) => [row.user_id, { many: row.many, last: msOf(row.last) }])),
          ),
        )

/** which of these people are on the roster themselves, and every unit they are in there */
export const ownUnits = (tenantId: string, batchId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed(new Map<string, ReadonlySet<string>>())
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant')
            .select(['userId', 'anchorLineage'])
            .where('tenantId', '=', tenantId)
            .where('batchId', '=', batchId)
            .where('status', '=', 'active')
            .where((eb) => eb('userId', '=', eb.fn.any(uuids(userIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, ReadonlySet<string>] => [
                  row.userId,
                  new Set(
                    ((row.anchorLineage ?? []) as readonly { nodeId: string }[]).map(
                      ({ nodeId }) => nodeId,
                    ),
                  ),
                ]),
              ),
          ),
        )
