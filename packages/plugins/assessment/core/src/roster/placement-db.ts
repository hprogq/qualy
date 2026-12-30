import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { scopeCoverage } from '@qualy/rbac-contract'
import { db, uuids } from '../db/sql.ts'
import type { MovedAs, Nowhere } from './kinds.ts'
import { type PeopleScope, peopleIn } from './table-db.ts'

// Where a round has somebody, beside where the organization has them now.
//
// Both are one line of text, made the same way of a frozen row and of a live
// one: the unit, its path, each level from the unit up to the root with its
// kind, and the kind of person. Names are left out on purpose - a class
// renamed has not moved anybody - and the path and the levels are in, because
// a class moved whole to another college keeps its id and still changes whose
// it is. Somebody the organization has nowhere is there by the word for why.
// Both are made in sql, so that the list and the write that settles one of
// its lines ask the same question.
//
// The levels above a unit are read once for each unit people stand at now,
// and not once for each of its people.

/** the units the members of these rounds stand at now, each with those above it */
const unitsNow = (tenantId: string, batchIds: readonly string[]) => sql<{
  stands_at: string
  lies_in: string
  steps: string
  lineage: unknown
}>`(
  select n.id as stands_at, n.path::text as lies_in,
         string_agg(a.id::text || ':' || coalesce(a.org_type_id::text, ''), ',' order by a.depth desc) as steps,
         jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                   order by a.depth desc) as lineage
    from org_nodes n
    join org_nodes a on a.tenant_id = n.tenant_id and a.path @> n.path
   where n.tenant_id = ${tenantId}::uuid
     and n.id in (select lu.primary_org_node_id
                    from batch_participants lp
                    join users lu on lu.tenant_id = lp.tenant_id and lu.id = lp.user_id
                   where lp.tenant_id = ${tenantId}::uuid and lp.batch_id = any(${uuids(batchIds)}))
   group by n.id, n.path)`

/** where the round has a member */
const FROZEN = sql<string>`(
  bp.assessment_anchor_node_id::text || '|' || bp.anchor_path::text || '|'
  || coalesce((
       select string_agg((step.value->>'nodeId') || ':' || coalesce(step.value->>'nodeTypeId', ''),
                         ',' order by step.at)
         from jsonb_array_elements(bp.anchor_lineage) with ordinality as step(value, at)), '')
  || '|' || bp.user_type_id::text)`

const NOWHERE_AS = sql<Nowhere | null>`case
  when su.deleted_at is not null then 'gone'
  when not su.enabled then 'disabled'
  when live.stands_at is null then 'unplaced' end`

/** where the organization has them */
const LIVE = sql<string>`coalesce(${NOWHERE_AS},
  live.stands_at::text || '|' || live.lies_in || '|' || live.steps || '|' || su.user_type_id::text)`

const fingerprintOf = (text: RawBuilder<string>) =>
  sql<string>`encode(sha256(convert_to(${text}, 'UTF8')), 'hex')`

/** the two differ, and nobody has decided about it yet */
const UNSETTLED = sql<boolean>`(${LIVE} <> ${FROZEN}
  and (bp.reconciled_org_state_hash is null or bp.reconciled_org_state_hash <> ${fingerprintOf(LIVE)}))`

/**
 * The members of a round the organization has elsewhere by now, by number and
 * then by name: whom of those looked for, and what became of each. A unit
 * beyond the reader is told from the others only where they are asked for.
 */
export const movedPeople = (
  scope: PeopleScope,
  under: readonly string[] | null,
  held: AuthorizationScope | null,
  /** of these people only */
  only?: readonly string[],
) =>
  db.query((k) =>
    peopleIn(k, scope)
      .$if(only !== undefined, (query) =>
        query.where((eb) => eb('bp.id', '=', eb.fn.any(uuids(only!)))),
      )
      .leftJoin(unitsNow(scope.tenantId, [scope.batchId]).as('live'), (join) =>
        join.on(sql<boolean>`live.stands_at = su.primary_org_node_id`),
      )
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'su.tenantId').onRef('n.id', '=', 'su.primaryOrgNodeId'),
      )
      .select((eb) => [
        'bp.id as whoId',
        sql<MovedAs>`case
          when ${NOWHERE_AS} = 'unplaced' then 'nowhere'
          when ${NOWHERE_AS} is not null then 'off'
          when not ${
            held === null
              ? eb.val(true)
              : scopeCoverage(held, {
                  id: eb.ref('n.id').$notNull(),
                  tenantId: eb.ref('n.tenantId').$notNull(),
                  path: eb.ref('n.path').$notNull(),
                })
          } then 'beyond'
          when live.stands_at <> bp.assessment_anchor_node_id then 'unit'
          when live.lies_in <> bp.anchor_path::text or live.lineage <> bp.anchor_lineage then 'above'
          else 'type' end`.as('became'),
      ])
      .where(UNSETTLED)
      .$if(under !== null, (query) =>
        query.where(sql<boolean>`bp.anchor_path = any(${under}::ltree[])`),
      )
      .orderBy('su.businessNo', (order) => order.asc().nullsLast())
      .orderBy('su.displayName')
      .orderBy('bp.id')
      .execute(),
  )

/** how many they are */
export const movedCount = (scope: PeopleScope, under: readonly string[] | null) =>
  Effect.map(movedPeople(scope, under, null), (rows) => rows.length)

/** which of these rounds have anybody of whom that is so */
export const movedIn = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed(new Set<string>())
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant as bp')
            .innerJoin('User as su', (join) =>
              join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
            )
            .leftJoin(unitsNow(tenantId, batchIds).as('live'), (join) =>
              join.on(sql<boolean>`live.stands_at = su.primary_org_node_id`),
            )
            .select('bp.batchId')
            .distinct()
            .where('bp.tenantId', '=', tenantId)
            .where((eb) => eb('bp.batchId', '=', eb.fn.any(uuids(batchIds))))
            .where('bp.status', '=', 'active')
            .where(UNSETTLED)
            .execute(),
        )
        .pipe(Effect.map((rows) => new Set(rows.map((row) => row.batchId))))

/** one level of a placement's lineage, from the unit up */
export interface PlacementStep {
  readonly nodeId: string
  readonly nodeTypeId: string | null
}

/** a placement as the round froze it or as the organization has it */
export interface PlacementSnapshot {
  readonly nodeId: string
  readonly path: string
  readonly lineage: readonly PlacementStep[]
  readonly userTypeId: string
}

export interface PlacementRow {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly frozen: PlacementSnapshot
  /** why there is no placement to sync to, when there is none */
  readonly unavailable: Nowhere | null
  readonly live: PlacementSnapshot | null
  /** what a decision about it is a decision about */
  readonly liveFingerprint: string
  /** the two differ, and nobody has decided about it yet */
  readonly unsettled: boolean
}

const stepsOf = (value: unknown): PlacementStep[] =>
  ((value ?? []) as Record<string, unknown>[]).map((step) => ({
    nodeId: String(step.nodeId),
    nodeTypeId: step.nodeTypeId == null ? null : String(step.nodeTypeId),
  }))

/** some members of a round, with where it has them and where the organization has */
export const participantPlacements = (tenantId: string, batchId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, PlacementRow>())
    : db
        .query((k) =>
          peopleIn(k, {
            tenantId,
            batchId,
            reach: undefined,
            search: '',
            named: [],
            numbers: [],
          })
            .leftJoin(unitsNow(tenantId, [batchId]).as('live'), (join) =>
              join.on(sql<boolean>`live.stands_at = su.primary_org_node_id`),
            )
            .select((eb) => [
              'bp.id as whoId',
              'bp.userId as accountId',
              'su.displayName as calledName',
              'su.businessNo as calledNumber',
              'bp.assessmentAnchorNodeId as frozenAt',
              eb.cast<string>('bp.anchorPath', 'text').as('frozenIn'),
              'bp.anchorLineage as frozenSteps',
              'bp.userTypeId as frozenKind',
              NOWHERE_AS.as('nowhere'),
              sql<string | null>`live.stands_at`.as('liveAt'),
              sql<string | null>`live.lies_in`.as('liveIn'),
              sql<unknown>`live.lineage`.as('liveSteps'),
              'su.userTypeId as liveKind',
              fingerprintOf(LIVE).as('seen'),
              UNSETTLED.as('unsettled'),
            ])
            .where((eb) => eb('bp.id', '=', eb.fn.any(uuids(ids))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, PlacementRow] => [
                  row.whoId,
                  {
                    participantId: row.whoId,
                    userId: row.accountId,
                    displayName: row.calledName,
                    businessNo: row.calledNumber ?? null,
                    frozen: {
                      nodeId: row.frozenAt,
                      path: row.frozenIn,
                      lineage: stepsOf(row.frozenSteps),
                      userTypeId: row.frozenKind,
                    },
                    unavailable: row.nowhere ?? null,
                    // a live person always has a unit, its path and a kind
                    // (users' check constraint); only a deleted one has none
                    live:
                      row.nowhere != null ||
                      row.liveAt == null ||
                      row.liveIn == null ||
                      row.liveKind == null
                        ? null
                        : {
                            nodeId: row.liveAt,
                            path: row.liveIn,
                            lineage: stepsOf(row.liveSteps),
                            userTypeId: row.liveKind,
                          },
                    liveFingerprint: row.seen,
                    unsettled: row.unsettled === true,
                  },
                ]),
              ),
          ),
        )

/** a decision about one member: whom, and what was looked at */
export interface Observed {
  readonly participantId: string
  readonly fingerprint: string
}

const observedAs = (observed: readonly Observed[]) => sql`unnest(
  ${uuids(observed.map(({ participantId }) => participantId))},
  ${observed.map(({ fingerprint }) => fingerprint)}::text[]) as asked (id, seen)`

/**
 * Takes the organization's placement of these members, of each that is still
 * where it was looked at. The fingerprint is part of the statement: somebody
 * moved again between the look and the press is not written to, and is not
 * among those that come back.
 */
export const syncParticipantPlacements = (
  tenantId: string,
  batchId: string,
  observed: readonly Observed[],
) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        update batch_participants bp
           set assessment_anchor_node_id = live.stands_at,
               anchor_path = live.lies_in::ltree,
               anchor_lineage = live.lineage,
               user_type_id = su.user_type_id,
               reconciled_org_state_hash = asked.seen,
               updated_at = now()
          from ${observedAs(observed)}, users su, ${unitsNow(tenantId, [batchId])} live
         where bp.tenant_id = ${tenantId}::uuid
           and bp.batch_id = ${batchId}::uuid
           and bp.id = asked.id
           and bp.status = 'active'
           and su.tenant_id = bp.tenant_id
           and su.id = bp.user_id
           and su.enabled
           and live.stands_at = su.primary_org_node_id
           and ${fingerprintOf(LIVE)} = asked.seen
        returning bp.id`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows.length))

/**
 * Keeps where the round has these members, and that the organization's word
 * on each was looked at, of each for whom it is still the same.
 */
export const keepParticipantPlacements = (
  tenantId: string,
  batchId: string,
  observed: readonly Observed[],
) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        update batch_participants bp
           set reconciled_org_state_hash = asked.seen,
               updated_at = now()
          from ${observedAs(observed)}, users su
          left join ${unitsNow(tenantId, [batchId])} live on live.stands_at = su.primary_org_node_id
         where bp.tenant_id = ${tenantId}::uuid
           and bp.batch_id = ${batchId}::uuid
           and bp.id = asked.id
           and bp.status = 'active'
           and su.tenant_id = bp.tenant_id
           and su.id = bp.user_id
           and ${fingerprintOf(LIVE)} = asked.seen
        returning bp.id`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows.length))
