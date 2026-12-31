import { Effect } from 'effect'
import { sql } from 'kysely'
import { type AuthorizationScope, scopeCoverage } from '@qualy/rbac-contract'
import { db, uuids } from '../db/sql.ts'

// Units, types and roles, as far as a form of this domain has to name them.

/** Exact stage anchors in active participants' frozen lineages. */
export const reviewMembershipNodes = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select((eb) =>
          sql<readonly { readonly nodeId: string }[]>`${eb.ref('anchorLineage')}`.as('lineage'),
        )
        .distinct()
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => [
        ...new Set(rows.flatMap((row) => row.lineage.map((step) => step.nodeId))),
      ]),
    )

export const nodesByIds = (tenantId: string, nodeIds: readonly string[]) =>
  nodeIds.length === 0
    ? Effect.succeed([] as { id: string; path: string }[])
    : db
        .query((k) =>
          k
            .selectFrom('OrgNode')
            .select(['id', 'path'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', nodeIds)
            // what a round or a grant newly points at has to be standing
            .where('deletedAt', 'is', null)
            .execute(),
        )
        .pipe(Effect.map((found) => found as { id: string; path: string }[]))

/**
 * The units a batch can be staffed at: where its people stand, and every
 * unit above them, narrowed to what this caller may manage.
 *
 * The anchors alone would be wrong. A round whose people sit in three classes
 * would need the same reviewer appointed three times, and a college-level one
 * could not be appointed at all - while the college plainly covers everybody
 * in it. Going up is safe because the assignment this feeds is confined to
 * the batch: authority given at the college reaches nothing outside the round.
 */
export const batchUnits = (tenantId: string, batchId: string, held: AuthorizationScope) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode as unit')
        .select([
          'unit.id',
          'unit.name',
          'unit.depth',
          'unit.parentId',
          'unit.orgTypeId',
          'unit.sortOrder',
        ])
        .distinct()
        .where('unit.tenantId', '=', tenantId)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('BatchParticipant as bp')
              .innerJoin('OrgNode as anchor', (join) =>
                join
                  .onRef('anchor.tenantId', '=', 'bp.tenantId')
                  .onRef('anchor.id', '=', 'bp.assessmentAnchorNodeId'),
              )
              .select(sql<number>`1`.as('one'))
              .whereRef('bp.tenantId', '=', 'unit.tenantId')
              .where('bp.batchId', '=', batchId)
              .where('bp.status', '=', 'active')
              .where(sql<boolean>`unit.path @> anchor.path`),
          ),
        )
        .where((eb) =>
          scopeCoverage(held, {
            id: eb.ref('unit.id'),
            tenantId: eb.ref('unit.tenantId'),
            path: eb.ref('unit.path'),
          }),
        )
        .orderBy('unit.depth')
        .orderBy('unit.name')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const within = new Set(rows.map((row) => row.id))
        return rows.map((row) => ({
          id: row.id,
          name: row.name,
          sortOrder: row.sortOrder,
          // a parent outside this set is not named: the tree a reader is shown
          // starts where the batch, and their own authority, does
          parentId: within.has(row.parentId as string) ? (row.parentId as string) : null,
          // what kind of unit it is, so a picker fed these can label and
          // filter by kind the way it does with the whole tree
          orgTypeId: row.orgTypeId,
        }))
      }),
    )

/** the unit each of these is a part of, where that is one of them as well */
export const unitAbove = (
  units: readonly {
    readonly id: string
    readonly name: string
    readonly parentId: string | null
  }[],
) => {
  const known = new Map(units.map((unit) => [unit.id, unit]))
  return (id: string): { readonly id: string; readonly name: string } | null => {
    const parent = known.get(known.get(id)?.parentId ?? '')
    return parent === undefined ? null : { id: parent.id, name: parent.name }
  }
}

/** the names of these units, leaving out the ones this reader cannot reach */
export const reachableNodeNames = (
  tenantId: string,
  nodeIds: readonly string[],
  held: AuthorizationScope,
) =>
  nodeIds.length === 0
    ? Effect.succeed(new Map<string, string>())
    : db
        .query((k) =>
          k
            .selectFrom('OrgNode')
            .select(['id', 'name'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', nodeIds as string[])
            .where((eb) =>
              scopeCoverage(held, {
                id: eb.ref('OrgNode.id'),
                tenantId: eb.ref('OrgNode.tenantId'),
                path: eb.ref('OrgNode.path'),
              }),
            )
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

/** a unit as it stands in the organization; named only to whoever runs it */
export interface PlacedUnit {
  readonly id: string
  readonly path: string
  readonly typeId: string
  readonly name: string | null
}

/** where these units stand, and what they are called where the reader may know (§32.94) */
export const placedUnits = (
  tenantId: string,
  nodeIds: readonly string[],
  held: AuthorizationScope,
) =>
  nodeIds.length === 0
    ? Effect.succeed(new Map<string, PlacedUnit>())
    : db
        .query((k) =>
          k
            .selectFrom('OrgNode')
            .select((eb) => [
              'id',
              'path',
              'orgTypeId as typeId',
              eb
                .case()
                .when(
                  scopeCoverage(held, {
                    id: eb.ref('OrgNode.id'),
                    tenantId: eb.ref('OrgNode.tenantId'),
                    path: eb.ref('OrgNode.path'),
                  }),
                )
                .then(eb.ref('OrgNode.name'))
                .end()
                .as('name'),
            ])
            .where('tenantId', '=', tenantId)
            .where((eb) => eb('OrgNode.id', '=', eb.fn.any(uuids([...new Set(nodeIds)]))))
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row): [string, PlacedUnit] => [row.id, row]))))

/** what these units are called, one no longer in use included */
export const unitNames = (tenantId: string, nodeIds: readonly string[]) =>
  nodeIds.length === 0
    ? Effect.succeed(new Map<string, string>())
    : db
        .query((k) =>
          k
            .selectFrom('OrgNode')
            .select(['id', 'name'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...nodeIds])
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

//
// Served from this domain rather than by sending the screen to org and auth
// (§22): a batch administrator holds assessment.batch.manage and nothing
// else, so the options a batch form needs are read with that permission or
// they are not readable at all.

/**
 * The units a caller may put a batch in front of, as a tree they can walk.
 *
 * The parent is named rather than the materialized path. The path is the
 * database's own addressing scheme for making subtree queries fast; handing
 * it to a browser publishes the shape and naming of an organization to
 * whoever can see a single leaf of it, and the picker needs no more than
 * which node hangs under which.
 */
export const scopeOptions = (tenantId: string, held: AuthorizationScope) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select(['id', 'name', 'depth', 'orgTypeId', 'sortOrder'])
        .select((eb) => [
          eb
            .selectFrom('OrgNode as above')
            .select((q) => q.cast<string>('above.id', 'text').as('id'))
            .whereRef('above.tenantId', '=', 'OrgNode.tenantId')
            // the path one level up, by ltree's own functions
            .where(
              'above.path',
              '=',
              sql<string>`subpath(${eb.ref('OrgNode.path')}, 0, nlevel(${eb.ref('OrgNode.path')}) - 1)`,
            )
            .as('parentId'),
        ])
        .where('tenantId', '=', tenantId)
        .where('deletedAt', 'is', null)
        .where((eb) =>
          scopeCoverage(held, {
            id: eb.ref('OrgNode.id'),
            tenantId: eb.ref('OrgNode.tenantId'),
            path: eb.ref('OrgNode.path'),
          }),
        )
        .orderBy(sql`org_nodes.path`)
        .execute(),
    )
    .pipe(
      Effect.map(
        (found) =>
          found as {
            id: string
            name: string
            parentId: string | null
            depth: number
            orgTypeId: string
            sortOrder: number
          }[],
      ),
    )

/** the kinds of these units, named, for a picker that narrows by kind */
export const orgTypesNamed = (tenantId: string, orgTypeIds: readonly string[]) =>
  orgTypeIds.length === 0
    ? Effect.succeed([] as readonly { id: string; name: string }[])
    : db.query((k) =>
        k
          .selectFrom('OrgType')
          .select(['id', 'name'])
          .where('tenantId', '=', tenantId)
          .where('id', 'in', [...orgTypeIds])
          .orderBy('name')
          .orderBy('id')
          .execute(),
      )

export const userTypeOptions = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('UserType')
        .select(['id', 'code', 'name'])
        .where('tenantId', '=', tenantId)
        .where('enabled', '=', true)
        .orderBy('sortOrder')
        .orderBy('name')
        .execute(),
    )
    .pipe(Effect.map((found) => found as { id: string; code: string; name: string }[]))
