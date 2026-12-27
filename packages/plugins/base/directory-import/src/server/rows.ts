import { Effect } from 'effect'
import { sql } from 'kysely'
import { scopeCoverage } from '@qualy/rbac-contract'
import { db } from './db.ts'

// Imports as they are kept, and what became of the people and units they made.

// --- queries ---

export type ImportRow =
  Effect.Success<ReturnType<typeof importOf>> extends infer R ? NonNullable<R> : never

const importColumns = (k: Parameters<Parameters<typeof db.query>[0]>[0]) =>
  k
    .selectFrom('DirectoryImport as i')
    .leftJoin('User as a', (join) =>
      join.onRef('a.tenantId', '=', 'i.tenantId').onRef('a.id', '=', 'i.actorId'),
    )
    .leftJoin('UserType as t', (join) =>
      join.onRef('t.tenantId', '=', 'i.tenantId').onRef('t.id', '=', 'i.userTypeId'),
    )
    .select([
      'i.id',
      'i.filenameSnapshot',
      'i.sizeBytes',
      'i.actorId',
      'i.userTypeId',
      'i.anchorNodeId',
      'i.chainSnapshot',
      'i.sourceRowCount',
      'i.createdUserCount',
      'i.existingUserCount',
      'i.createdNodeCount',
      'i.reusedNodeCount',
      'a.displayName as actorName',
      't.name as userTypeName',
    ])
    .select(['i.createdAt'])
    .select([sql<string>`i.created_at::text`.as('cursorAt')])

export const importOf = (tenantId: string, importId: string) =>
  db
    .query((k) =>
      importColumns(k)
        .where('i.tenantId', '=', tenantId)
        .where('i.id', '=', importId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export const importsPage = (input: {
  tenantId: string
  scope: Parameters<typeof scopeCoverage>[0]
  offset: number
  limit: number
}) =>
  db.query((k) => {
    const query = importColumns(k)
      // outer: an anchor another import's cleaning took away leaves the
      // import to tenant-wide readers rather than to nobody
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'i.tenantId').onRef('n.id', '=', 'i.anchorNodeId'),
      )
      .where('i.tenantId', '=', input.tenantId)
      .where((eb) =>
        scopeCoverage(input.scope, {
          tenantId: eb.ref('n.tenantId'),
          id: eb.ref('n.id'),
          path: eb.ref('n.path'),
        }),
      )
      .orderBy('i.createdAt', 'desc')
      .orderBy('i.id', 'desc')
      .limit(input.limit)
      .offset(input.offset)
    return query.execute()
  })

/** how many imports this reader can reach, for the page numbers */
export const importsCount = (input: {
  tenantId: string
  scope: Parameters<typeof scopeCoverage>[0]
}) =>
  db.query((k) =>
    k
      .selectFrom('DirectoryImport as i')
      // outer: an anchor another import's cleaning took away leaves the
      // import to tenant-wide readers rather than to nobody
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'i.tenantId').onRef('n.id', '=', 'i.anchorNodeId'),
      )
      .where('i.tenantId', '=', input.tenantId)
      .where((eb) =>
        scopeCoverage(input.scope, {
          tenantId: eb.ref('n.tenantId'),
          id: eb.ref('n.id'),
          path: eb.ref('n.path'),
        }),
      )
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow()
      .then((row) => Number(row.count)),
  )

/** the units the scope reaches */
export const unitsReached = (tenantId: string, scope: Parameters<typeof scopeCoverage>[0]) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .select(['n.id', 'n.name', 'n.parentId', 'n.sortOrder', 'n.orgTypeId'])
      .where('n.tenantId', '=', tenantId)
      .where('n.deletedAt', 'is', null)
      .where((eb) =>
        scopeCoverage(scope, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }),
      )
      .execute(),
  )

/** which of these units the scope reaches, by the one predicate every read uses */
export const nodesReached = (
  tenantId: string,
  scope: Parameters<typeof scopeCoverage>[0],
  nodeIds: readonly string[],
) =>
  nodeIds.length === 0
    ? Effect.succeed(new Set<string>())
    : db.query((k) =>
        k
          .selectFrom('OrgNode as n')
          .select('n.id')
          .where('n.tenantId', '=', tenantId)
          .where('n.id', 'in', [...new Set(nodeIds)])
          .where((eb) =>
            scopeCoverage(scope, {
              tenantId: eb.ref('n.tenantId'),
              id: eb.ref('n.id'),
              path: eb.ref('n.path'),
            }),
          )
          .execute()
          .then((rows) => new Set(rows.map((row) => row.id))),
      )

export const standingOf = (tenantId: string, importId: string) =>
  db.query((k) =>
    k
      .selectFrom('DirectoryImportRow as r')
      .leftJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.userId'),
      )
      .where('r.tenantId', '=', tenantId)
      .where('r.importId', '=', importId)
      .where('r.disposition', '=', 'created')
      .select((eb) => [
        eb.fn.count<number>('r.id').filterWhere('u.deletedAt', 'is', null).as('living'),
        eb.fn.count<number>('r.id').filterWhere('u.deletedAt', 'is not', null).as('deleted'),
      ])
      .executeTakeFirstOrThrow()
      .then((row) => ({ living: Number(row.living), deleted: Number(row.deleted) })),
  )

export const eventsOf = (tenantId: string, importId: string) =>
  db.query((k) =>
    k
      .selectFrom('DirectoryImportEvent as e')
      .leftJoin('User as a', (join) =>
        join.onRef('a.tenantId', '=', 'e.tenantId').onRef('a.id', '=', 'e.actorId'),
      )
      .select([
        'e.id',
        'e.kind',
        'e.actorId',
        'e.reason',
        'e.affectedUserCount',
        'e.deletedNodeCount',
        'e.retainedNodeCount',
        'a.displayName as actorName',
      ])
      .select(['e.createdAt'])
      .where('e.tenantId', '=', tenantId)
      .where('e.importId', '=', importId)
      .orderBy('e.createdAt', 'desc')
      .execute(),
  )

export const nodesOf = (tenantId: string, importId: string) =>
  db.query((k) =>
    k
      .selectFrom('DirectoryImportNode as n')
      .leftJoin('OrgNode as o', (join) =>
        join.onRef('o.tenantId', '=', 'n.tenantId').onRef('o.id', '=', 'n.orgNodeId'),
      )
      .select([
        'n.id',
        'n.orgNodeId',
        'n.pathSnapshot',
        'n.depthInImport',
        'n.disposition',
        'o.id as presentId',
      ])
      .where('n.tenantId', '=', tenantId)
      .where('n.importId', '=', importId)
      .orderBy('n.depthInImport', 'asc')
      .orderBy('n.pathSnapshot', 'asc')
      .execute(),
  )

/** the rows of an import placed where the reader's authority reaches */
const visibleRows = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  input: { tenantId: string; importId: string; scope: Parameters<typeof scopeCoverage>[0] },
) =>
  k
    .selectFrom('DirectoryImportRow as r')
    // where the row placed the person; a unit since purged is reached by
    // nobody below the tenant, the same as any other node that is not there
    .leftJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'r.tenantId').onRef('n.id', '=', 'r.primaryOrgNodeIdSnapshot'),
    )
    .where('r.tenantId', '=', input.tenantId)
    .where('r.importId', '=', input.importId)
    .where((eb) =>
      scopeCoverage(input.scope, {
        tenantId: eb.ref('n.tenantId'),
        id: eb.ref('n.id'),
        path: eb.ref('n.path'),
      }),
    )

export const rowsPage = (input: {
  tenantId: string
  importId: string
  scope: Parameters<typeof scopeCoverage>[0]
  offset: number
  limit: number
}) =>
  db.query((k) => {
    const query = visibleRows(k, input)
      .leftJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.userId'),
      )
      .select([
        'r.sourceRowNo',
        'r.userId',
        'r.businessNoSnapshot',
        'r.displayNameSnapshot',
        'r.primaryOrgPathSnapshot',
        'r.disposition',
        'u.id as presentId',
        'u.enabled',
        'u.deletedAt',
      ])
      .orderBy('r.sourceRowNo', 'asc')
      .limit(input.limit)
      .offset(input.offset)
    return query.execute()
  })

export const rowsCount = (input: {
  tenantId: string
  importId: string
  scope: Parameters<typeof scopeCoverage>[0]
}) =>
  db.query((k) =>
    visibleRows(k, input)
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow()
      .then((row) => Number(row.count)),
  )

export const livingCreatedUserIds = (tenantId: string, importId: string) =>
  db.query((k) =>
    k
      .selectFrom('DirectoryImportRow as r')
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.userId'),
      )
      .select('u.id')
      .where('r.tenantId', '=', tenantId)
      .where('r.importId', '=', importId)
      .where('r.disposition', '=', 'created')
      .where('u.deletedAt', 'is', null)
      .orderBy('r.sourceRowNo', 'asc')
      .execute()
      .then((rows) => rows.map((row) => row.id)),
  )

export const reversalStanding = (tenantId: string, importId: string) =>
  Effect.gen(function* () {
    const counted = yield* db.query((k) =>
      k
        .selectFrom('DirectoryImportRow as r')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.userId'),
        )
        .where('r.tenantId', '=', tenantId)
        .where('r.importId', '=', importId)
        .where('r.disposition', '=', 'created')
        .select((eb) => [
          eb.fn.count<number>('r.id').filterWhere('u.deletedAt', 'is', null).as('toRetire'),
          eb.fn
            .count<number>('r.id')
            .filterWhere((where) =>
              where.or([where('u.id', 'is', null), where('u.deletedAt', 'is not', null)]),
            )
            .as('alreadyGone'),
        ])
        .executeTakeFirstOrThrow(),
    )
    const withBindings = yield* db.query((k) =>
      k
        .selectFrom('DirectoryImportRow as r')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.userId'),
        )
        .innerJoin('UserAuthBinding as b', (join) =>
          join.onRef('b.tenantId', '=', 'r.tenantId').onRef('b.userId', '=', 'r.userId'),
        )
        .where('r.tenantId', '=', tenantId)
        .where('r.importId', '=', importId)
        .where('r.disposition', '=', 'created')
        .where('u.deletedAt', 'is', null)
        .where('b.revokedAt', 'is', null)
        .select((eb) => eb.fn.count<number>('r.id').distinct().as('n'))
        .executeTakeFirstOrThrow(),
    )
    const withGrants = yield* db.query((k) =>
      k
        .selectFrom('DirectoryImportRow as r')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.userId'),
        )
        .innerJoin('RoleGrant as g', (join) =>
          join.onRef('g.tenantId', '=', 'r.tenantId').onRef('g.userId', '=', 'r.userId'),
        )
        .where('r.tenantId', '=', tenantId)
        .where('r.importId', '=', importId)
        .where('r.disposition', '=', 'created')
        .where('u.deletedAt', 'is', null)
        .where('g.revokedAt', 'is', null)
        .select((eb) => eb.fn.count<number>('r.id').distinct().as('n'))
        .executeTakeFirstOrThrow(),
    )
    return {
      toRetire: Number(counted.toRetire),
      alreadyGone: Number(counted.alreadyGone),
      withBindings: Number(withBindings.n),
      withGrants: Number(withGrants.n),
    }
  })

export const assignableUserTypes = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType')
      .select(['id', 'name'])
      .where('tenantId', '=', tenantId)
      .where('enabled', '=', true)
      .where('isSystem', '=', false)
      .orderBy('sortOrder', 'asc')
      .orderBy('name', 'asc')
      .execute(),
  )
