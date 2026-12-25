import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf, msOrNull } from '../db/sql.ts'

// One person of a round, as its roster has them.

export const memberFacts = (tenantId: string, batchId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant as bp')
        .leftJoin('User as who', (join) =>
          join.onRef('who.tenantId', '=', 'bp.tenantId').onRef('who.id', '=', 'bp.excludedBy'),
        )
        .select([
          'bp.status as stands',
          'bp.anchorLineage as steps',
          'bp.userTypeId as kindOf',
          epoch('bp.included_at').as('joinedMs'),
          epoch('bp.excluded_at').as('goneMs'),
          'who.displayName as byName',
          'bp.exclusionReason as why',
        ])
        .where('bp.tenantId', '=', tenantId)
        .where('bp.batchId', '=', batchId)
        .where('bp.id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : {
              onRoster: row.stands === 'active',
              /** the units from the root down to the one they stand at */
              unitIds: row.steps.map(({ nodeId }) => String(nodeId)).toReversed(),
              userTypeId: row.kindOf,
              joinedAt: msOf(row.joinedMs),
              removed:
                row.stands === 'active'
                  ? null
                  : {
                      at: msOrNull(row.goneMs) ?? 0,
                      byName: row.byName ?? null,
                      reason: row.why ?? null,
                    },
            },
      ),
    )

/** the claims of one person that wait for a reviewer, with whom each may wait for */
export const claimsWithReviewers = (tenantId: string, participantId: string) =>
  db.query((k) =>
    k
      .selectFrom('ReviewInstance as ri')
      .innerJoin('Entry as e', (join) =>
        join
          .onRef('e.tenantId', '=', 'ri.tenantId')
          .onRef('e.currentReviewInstanceId', '=', 'ri.id'),
      )
      .innerJoin('EntryRevision as er', (join) =>
        join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
      )
      .innerJoin('BatchParticipant as bp', (join) =>
        join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
      )
      .select([
        'e.id as claimId',
        'ri.id as roundId',
        'ri.currentRoute as onRoute',
        sql<string>`ri.current_node_id`.as('atNode'),
        'ri.currentRoleIds as byRoles',
        'er.actorId as filedBy',
        'bp.userId as subject',
      ])
      .where('ri.tenantId', '=', tenantId)
      .where('ri.state', '=', 'active')
      .where('ri.currentNodeId', 'is not', null)
      .where('e.participantId', '=', participantId)
      .execute(),
  )
