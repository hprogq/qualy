import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, uuids } from '../db/sql.ts'
import { membersIn, type MemberScope } from '../roster/table-db.ts'
import type { Place } from './places.ts'

// Whose figures a reader gets: the people of the round their standing covers,
// and where the round has each of them.

/** where people stand, a place to a row with everybody at it */
export interface Peopled extends Place {
  readonly people: readonly string[]
}

/** the people on the roster now whom a scope reaches, place by place */
export const peopledPlaces = (scope: MemberScope) =>
  db
    .query((k) =>
      membersIn(k, scope, 'active')
        .select([
          sql<
            readonly { nodeId: string; nodeTypeId: string }[]
          >`min(bp.anchor_lineage::text)::jsonb`.as('lineage'),
          sql<string[]>`array_agg(bp.id::text)`.as('who'),
        ])
        .groupBy('bp.anchorPath')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map(({ lineage, who }): Peopled => ({
          units: lineage.map(({ nodeId, nodeTypeId }) => ({ id: nodeId, typeId: nodeTypeId })),
          people: who,
        })),
      ),
    )

/**
 * Everybody the round ever had whom a scope reaches, on the roster or taken
 * off it since: a copy of the round names whoever was on it then.
 */
export const everReached = (scope: MemberScope) =>
  db
    .query((k) =>
      membersIn(k, scope, 'active')
        .select('bp.id as whoId')
        .unionAll(membersIn(k, scope, 'excluded').select('bp.id as whoId'))
        .execute(),
    )
    .pipe(Effect.map((rows): ReadonlySet<string> => new Set(rows.map(({ whoId }) => whoId))))

/** what the units are called, and how they are put in order beside one another */
export const unitsCalled = (tenantId: string, unitIds: readonly string[]) =>
  unitIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('OrgNode')
          .select(['id', 'name', 'sortOrder'])
          .where('tenantId', '=', tenantId)
          .where((eb) => eb('id', '=', eb.fn.any(uuids(unitIds))))
          .execute(),
      )

/** who these people are, for a list of them */
export const peopleCalled = (tenantId: string, batchId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, { name: string; businessNo: string | null }>())
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant as bp')
            .innerJoin('User as su', (join) =>
              join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
            )
            .select(['bp.id as whoId', 'su.displayName as called', 'su.businessNo as numbered'])
            .where('bp.tenantId', '=', tenantId)
            .where('bp.batchId', '=', batchId)
            .where((eb) => eb('bp.id', '=', eb.fn.any(uuids(ids))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row) => [
                  row.whoId,
                  { name: row.called, businessNo: row.numbered ?? null },
                ]),
              ),
          ),
        )
