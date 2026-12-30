import { Effect } from 'effect'
import { sql } from 'kysely'
import { pageWindow } from '@qualy/api-kit/schema'
import { db, uuids } from '../db/sql.ts'
import type { ResolvedPolicy } from './chain.ts'

// Every open round, for the sweep that notices the ones nobody can judge.

export interface PatrolRow {
  id: string
  batchId: string
  state: 'active' | 'blocked'
  /** why nobody could act when it was last looked at; null while somebody can */
  blockedReason: string | null
  currentRoute: 'normal' | 'escalation'
  currentStageId: string
  /** the frozen routes, for reading the current stage's quorum */
  effectivePolicy: ResolvedPolicy
  currentNodeId: string | null
  currentRoleIds: readonly string[]
  subjectUserId: string
  actorId: string
  /** the participant's frozen lineage, for asking a vacant step again */
  lineage: readonly { nodeId: string; nodeTypeId: string }[]
}

/** every open round in a tenant, with what deciding its stage needs */
export const openInstances = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .innerJoin('EntryRevision as er', (join) =>
          join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
        )
        .select([
          'ri.id',
          'ri.state',
          'ri.blockedReason',
          'ri.currentRoute',
          'ri.currentStageId',
          'ri.effectivePolicy',
          'ri.currentNodeId',
          'ri.currentRoleIds',
          'e.batchId',
          'bp.userId as subjectUserId',
          'bp.anchorLineage',
          'er.actorId',
        ])
        .where('ri.tenantId', '=', tenantId)
        .where('ri.state', 'in', ['active', 'blocked'])
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): PatrolRow => ({
          id: row.id,
          batchId: row.batchId,
          state: row.state as PatrolRow['state'],
          blockedReason: row.blockedReason ?? null,
          currentRoute: row.currentRoute as PatrolRow['currentRoute'],
          currentStageId: row.currentStageId,
          effectivePolicy: row.effectivePolicy,
          currentNodeId: row.currentNodeId,
          currentRoleIds: row.currentRoleIds,
          subjectUserId: row.subjectUserId,
          actorId: row.actorId,
          lineage: (row.anchorLineage ?? []) as PatrolRow['lineage'],
        })),
      ),
    )

/** the rounds nobody can currently act on, grouped the way an alert panel reads them */
export const blockedGroups = (tenantId: string, batchId: string, page: number) =>
  db.query(async (k) => {
    const grouped = k
      .selectFrom('ReviewInstance as ri')
      .innerJoin('Entry as e', (join) =>
        join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
      )
      // left, because a round stopped at a step that resolved to no unit
      // has no node to join to, and those are exactly the ones an
      // administrator most needs to see: a duty nobody anywhere holds
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'ri.tenantId').onRef('n.id', '=', 'ri.currentNodeId'),
      )
      .select((eb) => [
        'ri.currentNodeId as nodeId',
        'n.name as nodeName',
        // the unit from the root down, as the organization names it
        // today: two classes called 1 are told apart by where they sit
        eb
          .selectFrom('OrgNode as a')
          .select((agg) => agg.fn.agg<string[]>('array_agg', ['a.name']).orderBy('a.depth').as('p'))
          .where('a.tenantId', '=', tenantId)
          // ltree containment, PostgreSQL's own operator
          .where((q) => sql<boolean>`${q.ref('a.path')} @> ${q.ref('n.path')}`)
          .as('unitPath'),
        'ri.currentRoleIds as roleIds',
        'ri.blockedReason as reason',
        eb.fn.countAll<string>().as('waiting'),
      ])
      .where('ri.tenantId', '=', tenantId)
      .where('e.batchId', '=', batchId)
      .where('ri.state', '=', 'blocked')
      .groupBy(['ri.currentNodeId', 'n.name', 'n.path', 'ri.currentRoleIds', 'ri.blockedReason'])
    const summary = await k
      .selectFrom(grouped.as('g'))
      .select((eb) => [
        eb.fn.countAll<string>().as('groups'),
        eb.fn.count<string>('g.nodeId').distinct().as('units'),
        eb.fn.sum<string>('g.waiting').as('waiting'),
      ])
      .executeTakeFirstOrThrow()
    const pageSize = 20
    const groupTotal = Number(summary.groups)
    const window = pageWindow(page, pageSize, groupTotal)
    // Paths and IDs give the rows a total order across pages.
    const rows = await grouped
      .orderBy('unitPath', (order) => order.asc().nullsFirst())
      .orderBy('nodeId')
      .orderBy('roleIds')
      .orderBy('reason')
      .offset(window.offset)
      .limit(pageSize)
      .execute()
    return {
      blocked: {
        groupPage: window.page,
        groupTotal,
        pageSize,
        waiting: Number(summary.waiting ?? 0),
        units: Number(summary.units),
      },
      groups: rows.map((row) => {
        const reason: 'no-assignee' | 'no-independent-reviewer' | 'panel-seat-unfilled' =
          row.reason === 'no-independent-reviewer' || row.reason === 'panel-seat-unfilled'
            ? row.reason
            : 'no-assignee'
        return {
          nodeId: row.nodeId === null ? null : String(row.nodeId),
          nodeName: row.nodeName === null ? null : String(row.nodeName),
          unitPath: (row.unitPath ?? []).map(String),
          roleIds: row.roleIds.map(String),
          reason,
          waiting: Number(row.waiting),
        }
      }),
    }
  })

/** which of these batches have a round nobody can currently act on */
export const blockedIn = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed(new Set<string>())
    : db
        .query((k) =>
          k
            .selectFrom('ReviewInstance as ri')
            .innerJoin('Entry as e', (join) =>
              join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
            )
            .select('e.batchId')
            .distinct()
            .where('ri.tenantId', '=', tenantId)
            .where((eb) => eb('e.batchId', '=', eb.fn.any(uuids(batchIds))))
            .where('ri.state', '=', 'blocked')
            .execute(),
        )
        .pipe(Effect.map((rows) => new Set(rows.map((row) => row.batchId))))

/** the tenants with open rounds at all, so the patrol visits nothing empty */
export const tenantsWithOpenRounds = db
  .query((k) =>
    k
      .selectFrom('ReviewInstance')
      .select(['tenantId'])
      .distinct()
      .where('state', 'in', ['active', 'blocked'])
      .execute(),
  )
  .pipe(Effect.map((rows) => rows.map((row) => row.tenantId)))
