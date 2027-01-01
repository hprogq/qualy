import { Effect } from 'effect'
import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import { sql } from 'kysely'
import { entities } from '../db/entities.ts'

// What org's queries may reach: its own tables and nothing else.
//
// org reads no other plugin's rows - it asks auth and rbac instead, through
// their services - so the closure is exactly this plugin's entities. The
// scope handle carries the ambient manager: a call made inside a transaction
// joins it by construction, which is what the explicit `em` parameter used
// to spell at every signature.

export const db = Db.scope([...entities] as const)

/** the builder fragment helpers receive, inside a query's callback */
type Db = ScopedKysely<readonly [...typeof entities]>

/**
 * Serializes every structural write of one tenant.
 *
 * rbac's assignment writes and auth's identity writes take the same lock, so
 * the three plugins cannot interleave a retype with a grant or a transfer.
 */
export const lockTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('locked'))
      .where('id', '=', tenantId)
      .forUpdate()
      .execute(),
  )

// --- org types ---

const typeColumns = ['id', 'name', 'sortOrder', 'createdAt'] as const

export const listTypes = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgType')
      .select(typeColumns)
      .where('tenantId', '=', tenantId)
      .orderBy('sortOrder')
      .orderBy('name')
      .execute(),
  )

export const oneType = (tenantId: string, typeId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgType')
      .select(typeColumns)
      .where('tenantId', '=', tenantId)
      .where('id', '=', typeId)
      .executeTakeFirst(),
  )

export const countTypes = (tenantId: string, typeIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgType')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('tenantId', '=', tenantId)
        .where('id', 'in', typeIds)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.count ?? 0))

export const insertType = (input: { tenantId: string; name: string; sortOrder: number }) =>
  db.query((k) =>
    k.insertInto('OrgType').values(input).returning(typeColumns).executeTakeFirstOrThrow(),
  )

export const updateType = (
  tenantId: string,
  typeId: string,
  fields: { name?: string; sortOrder?: number },
) =>
  db.query((k) =>
    k
      .updateTable('OrgType')
      .set({
        ...(fields.name === undefined ? {} : { name: fields.name }),
        ...(fields.sortOrder === undefined ? {} : { sortOrder: fields.sortOrder }),
        updatedAt: sql<Date>`now()`,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', typeId)
      .execute(),
  )

/**
 * Whether any unit STILL STANDING is of this kind.
 *
 * Kept apart from the binned ones on purpose: a unit in the bin is of this
 * kind too - putting it back needs the kind to exist - so the kind cannot be
 * dropped either way, but the two say different things to whoever is being
 * refused. "Somewhere in the structure" is a place to go and look; "in the
 * bin" is a different action entirely.
 */
export const typeHasLiveNodes = (tenantId: string, typeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('orgTypeId', '=', typeId)
        .where('deletedAt', 'is', null)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const typeHasNodes = (tenantId: string, typeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('orgTypeId', '=', typeId)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** how many units are of a kind, standing and in the bin */
export const unitsOfType = (tenantId: string, typeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select((eb) => [
          eb.fn.countAll<string>().filterWhere('deletedAt', 'is', null).as('standing'),
          eb.fn.countAll<string>().filterWhere('deletedAt', 'is not', null).as('binned'),
        ])
        .where('tenantId', '=', tenantId)
        .where('orgTypeId', '=', typeId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => ({ standing: Number(row.standing), binned: Number(row.binned) })))

export const deleteType = (tenantId: string, typeId: string) =>
  db.query((k) =>
    k.deleteFrom('OrgType').where('tenantId', '=', tenantId).where('id', '=', typeId).execute(),
  )

// --- the rules between them ---

export const listRules = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgTypeRule as r')
      .innerJoin('OrgType as p', (join) =>
        join.onRef('p.tenantId', '=', 'r.tenantId').onRef('p.id', '=', 'r.parentTypeId'),
      )
      .innerJoin('OrgType as c', (join) =>
        join.onRef('c.tenantId', '=', 'r.tenantId').onRef('c.id', '=', 'r.childTypeId'),
      )
      .where('r.tenantId', '=', tenantId)
      .select(['r.parentTypeId', 'r.childTypeId'])
      .orderBy('p.sortOrder')
      .orderBy('p.name')
      .orderBy('c.sortOrder')
      .orderBy('c.name')
      .execute(),
  )

export const ruleExists = (tenantId: string, parentTypeId: string, childTypeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgTypeRule')
        .select('parentTypeId')
        .where('tenantId', '=', tenantId)
        .where('parentTypeId', '=', parentTypeId)
        .where('childTypeId', '=', childTypeId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether adding parent -> child would close a cycle.
 *
 * It would exactly when parent is already reachable from child by walking
 * existing rules downward, so the rule graph stays a dag.
 */
export const ruleWouldCycle = (tenantId: string, parentTypeId: string, childTypeId: string) =>
  db
    .query((k) =>
      k
        .withRecursive('reach', (db) =>
          db
            .selectFrom('OrgTypeRule')
            .select('childTypeId')
            .where('tenantId', '=', tenantId)
            .where('parentTypeId', '=', childTypeId)
            .union((again) =>
              again
                .selectFrom('OrgTypeRule as r')
                .innerJoin('reach', 'reach.childTypeId', 'r.parentTypeId')
                .select('r.childTypeId')
                .where('r.tenantId', '=', tenantId),
            ),
        )
        .selectFrom('reach')
        .select('childTypeId')
        .where('childTypeId', '=', parentTypeId)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertRule = (input: {
  tenantId: string
  parentTypeId: string
  childTypeId: string
}) => db.query((k) => k.insertInto('OrgTypeRule').values(input).execute())

/** a rule is in use when an actual parent-child node pair depends on it */
export const ruleInUse = (tenantId: string, parentTypeId: string, childTypeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode as child')
        .innerJoin('OrgNode as above', (join) =>
          join
            .onRef('above.tenantId', '=', 'child.tenantId')
            .onRef('above.id', '=', 'child.parentId'),
        )
        .where('child.tenantId', '=', tenantId)
        // a unit in the bin holds no rule open; putting it back asks again
        .where('child.deletedAt', 'is', null)
        .where('above.orgTypeId', '=', parentTypeId)
        .where('child.orgTypeId', '=', childTypeId)
        .select('child.id')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const deleteRule = (tenantId: string, parentTypeId: string, childTypeId: string) =>
  db.query((k) =>
    k
      .deleteFrom('OrgTypeRule')
      .where('tenantId', '=', tenantId)
      .where('parentTypeId', '=', parentTypeId)
      .where('childTypeId', '=', childTypeId)
      .execute(),
  )

// --- nodes ---

/**
 * What a node row carries.
 *
 * `path` is cast to text because ltree comes back as an opaque value
 * otherwise, and every caller compares it as a string.
 */
const nodeColumns = (k: Db) =>
  k
    .selectFrom('OrgNode')
    // the structure is the units still standing; the ones taken out of it
    // are read by their own two queries below
    .where('deletedAt', 'is', null)
    .select([
      'id',
      'parentId',
      'orgTypeId',
      'name',
      'depth',
      'sortOrder',
      sql<string>`path::text`.as('path'),
    ])

export type NodeRow =
  Effect.Success<ReturnType<typeof rootNode>> extends infer R ? NonNullable<R> : never

export const oneNode = (tenantId: string, nodeId: string) =>
  db.query((k) =>
    nodeColumns(k).where('tenantId', '=', tenantId).where('id', '=', nodeId).executeTakeFirst(),
  )

/** the child of a parent bearing exactly this name; names are unique under a parent */
export const childNamed = (tenantId: string, parentId: string, name: string) =>
  db.query((k) =>
    nodeColumns(k)
      .where('tenantId', '=', tenantId)
      .where('parentId', '=', parentId)
      .where('name', '=', name)
      .executeTakeFirst(),
  )

/** the names of the units over each of these, from the root down, whether they still stand or not */
export const namesAbove = (tenantId: string, nodeIds: readonly string[]) =>
  db
    .query((k) =>
      nodeIds.length === 0
        ? Promise.resolve([])
        : k
            .selectFrom('OrgNode as n')
            .innerJoin('OrgNode as up', (join) =>
              join
                .onRef('up.tenantId', '=', 'n.tenantId')
                .onRef('up.id', '!=', 'n.id')
                .on(sql<boolean>`${sql.ref('up.path')} @> ${sql.ref('n.path')}`),
            )
            .select(['n.id', 'up.name'])
            .where('n.tenantId', '=', tenantId)
            .where('n.id', 'in', nodeIds)
            .orderBy('up.depth')
            .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const above = new Map<string, string[]>(nodeIds.map((id) => [id, []]))
        for (const { id, name } of rows) above.get(id)!.push(name)
        return above
      }),
    )

/** which of these names children of a parent already bear */
export const namesTaken = (tenantId: string, parentId: string, names: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('name')
        .where('tenantId', '=', tenantId)
        .where('parentId', '=', parentId)
        .where('deletedAt', 'is', null)
        .where('name', 'in', names)
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ name }) => name)))

/** when a unit was made, which only its own page says */
export const nodeCreatedAt = (tenantId: string, nodeId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode')
      .select('createdAt')
      .where('tenantId', '=', tenantId)
      .where('id', '=', nodeId)
      .executeTakeFirst(),
  )

export const rootNode = (tenantId: string) =>
  db.query((k) =>
    nodeColumns(k)
      .where('tenantId', '=', tenantId)
      .where('parentId', 'is', null)
      .executeTakeFirst(),
  )

export const nodesById = (tenantId: string, nodeIds: readonly string[]) =>
  db.query((k) => {
    if (nodeIds.length === 0) return Promise.resolve([])
    return nodeColumns(k).where('tenantId', '=', tenantId).where('id', 'in', nodeIds).execute()
  })

export const subtree = (tenantId: string, rootPath: string) =>
  db.query((k) =>
    nodeColumns(k)
      .where('tenantId', '=', tenantId)
      .where((eb) => sql<boolean>`${eb.ref('path')} <@ ${rootPath}::ltree`)
      .orderBy('path')
      .execute(),
  )

/** children whose own type the new parent type would not permit */
export const incompatibleChildTypes = (tenantId: string, nodeId: string, newTypeId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as child')
      .where('child.tenantId', '=', tenantId)
      .where('child.parentId', '=', nodeId)
      .where('child.deletedAt', 'is', null)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('OrgTypeRule as r')
              .select('r.parentTypeId')
              .where('r.tenantId', '=', tenantId)
              .where('r.parentTypeId', '=', newTypeId)
              .whereRef('r.childTypeId', '=', 'child.orgTypeId'),
          ),
        ),
      )
      .select('child.orgTypeId')
      .distinct()
      .execute(),
  )

export const setNodeType = (tenantId: string, nodeId: string, typeId: string) =>
  db.query((k) =>
    k
      .updateTable('OrgNode')
      .set({ orgTypeId: typeId, updatedAt: sql<Date>`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', nodeId)
      .execute(),
  )

export const hasChildren = (tenantId: string, nodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('parentId', '=', nodeId)
        .where('deletedAt', 'is', null)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** how many units stand right under each of these, leaving out these themselves */
export const childrenOutside = (tenantId: string, nodeIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select((eb) => ['parentId', eb.fn.countAll<string>().as('count')])
        .where('tenantId', '=', tenantId)
        .where('parentId', 'in', nodeIds)
        .where('id', 'not in', nodeIds)
        .where('deletedAt', 'is', null)
        .groupBy('parentId')
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.parentId!, Number(row.count)]))))

export const updateNodeFields = (
  tenantId: string,
  nodeId: string,
  fields: { name?: string; sortOrder?: number },
) =>
  db.query((k) =>
    k
      .updateTable('OrgNode')
      .set({
        ...(fields.name === undefined ? {} : { name: fields.name }),
        ...(fields.sortOrder === undefined ? {} : { sortOrder: fields.sortOrder }),
        updatedAt: sql<Date>`now()`,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', nodeId)
      .execute(),
  )

/**
 * Takes a unit out of the structure without dropping its row.
 *
 * Closed rounds and withdrawn grants still point at it, and a unit removed
 * by mistake has to be able to come back with its id - and so everything
 * that ever named it - intact.
 */
export const deleteNode = (tenantId: string, nodeId: string) =>
  db.query((k) =>
    k
      .updateTable('OrgNode')
      .set({ deletedAt: sql<Date>`now()`, updatedAt: sql<Date>`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', nodeId)
      .where('deletedAt', 'is', null)
      .execute(),
  )

/**
 * Drops a unit's row outright.
 *
 * Only for undoing the creation of a unit nothing has ever used - an import
 * taking back what it made. Every reference is a restrict foreign key, so the
 * database itself refuses the moment anything points here.
 */
export const purgeNode = (tenantId: string, nodeId: string) =>
  db.query((k) =>
    k.deleteFrom('OrgNode').where('tenantId', '=', tenantId).where('id', '=', nodeId).execute(),
  )

export const countDeletedNodes = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('tenantId', '=', tenantId)
        .where('deletedAt', 'is not', null)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

/** a page of the units taken out of the structure, most recently first */
export const deletedNodes = (tenantId: string, window: { offset: number; limit: number }) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .leftJoin('OrgNode as above', (join) =>
        join.onRef('above.tenantId', '=', 'n.tenantId').onRef('above.id', '=', 'n.parentId'),
      )
      .select([
        'n.id',
        'n.name',
        'n.orgTypeId',
        'n.deletedAt',
        'above.deletedAt as parentDeletedAt',
      ])
      .where('n.tenantId', '=', tenantId)
      .where('n.deletedAt', 'is not', null)
      .orderBy('n.deletedAt', 'desc')
      .orderBy('n.id')
      .offset(window.offset)
      .limit(window.limit)
      .execute(),
  )

export const oneDeletedNode = (tenantId: string, nodeId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode')
      .select(['id', 'name', 'parentId', 'orgTypeId', sql<string>`path::text`.as('path')])
      .where('tenantId', '=', tenantId)
      .where('id', '=', nodeId)
      .where('deletedAt', 'is not', null)
      .executeTakeFirst(),
  )

export const restoreNode = (tenantId: string, nodeId: string) =>
  db.query((k) =>
    k
      .updateTable('OrgNode')
      .set({ deletedAt: null, updatedAt: sql<Date>`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', nodeId)
      .execute(),
  )

/**
 * The snapshot a read projection runs in.
 *
 * Anchors and the tree have to resolve against the same view of the database:
 * without it a concurrent move can tear the response, and a grant revoked
 * mid-read can still contribute nodes. Postgres requires it as the
 * transaction's first statement, which is why it is a statement rather than an
 * option.
 */
export const readSnapshot = db.query((k) =>
  sql`set transaction isolation level repeatable read, read only`.execute(k),
)

/**
 * A new node, with its path written atomically with the row.
 *
 * The id comes from uuidv7() inside the statement so there is no window where
 * the row exists with a placeholder path: an insert from a one-row select that
 * mints the id, and derives the path from it in the same breath. The ltree
 * concatenation is PostgreSQL's own; the columns are the builder's.
 */
export const insertNode = (input: {
  tenantId: string
  parentId: string
  parentPath: string
  parentDepth: number
  orgTypeId: string
  name: string
  sortOrder: number
}) =>
  db.query((k) =>
    k
      .insertInto('OrgNode')
      .columns(['id', 'tenantId', 'parentId', 'orgTypeId', 'name', 'path', 'depth', 'sortOrder'])
      .expression((eb) =>
        eb
          .selectFrom(k.selectNoFrom(sql<string>`uuidv7()`.as('id')).as('v'))
          .select((row) => [
            'v.id',
            row.val(input.tenantId).as('tenantId'),
            row.val(input.parentId).as('parentId'),
            row.val(input.orgTypeId).as('orgTypeId'),
            row.val(input.name).as('name'),
            sql<string>`(${input.parentPath} || '.' || replace(${row.ref('v.id')}::text, '-', ''))::ltree`.as(
              'path',
            ),
            row.val(input.parentDepth + 1).as('depth'),
            row.val(input.sortOrder).as('sortOrder'),
          ]),
      )
      .returning((eb) => [
        'id',
        'parentId',
        'orgTypeId',
        'name',
        eb.cast<string>('path', 'text').as('path'),
        'depth',
        'sortOrder',
      ])
      .executeTakeFirstOrThrow(),
  )

/** the one unit under none, of a kind made for it */
export const insertRoot = (input: { tenantId: string; orgTypeId: string; name: string }) =>
  db.query((k) =>
    k
      .insertInto('OrgNode')
      .columns(['id', 'tenantId', 'orgTypeId', 'name', 'path', 'depth'])
      .expression((eb) =>
        eb
          .selectFrom(k.selectNoFrom(sql<string>`uuidv7()`.as('id')).as('v'))
          .select((row) => [
            'v.id',
            row.val(input.tenantId).as('tenantId'),
            row.val(input.orgTypeId).as('orgTypeId'),
            row.val(input.name).as('name'),
            sql<string>`replace(${row.ref('v.id')}::text, '-', '')::ltree`.as('path'),
            row.val(0).as('depth'),
          ]),
      )
      .returning((eb) => [
        'id',
        'parentId',
        'orgTypeId',
        'name',
        eb.cast<string>('path', 'text').as('path'),
        'depth',
      ])
      .executeTakeFirstOrThrow(),
  )

export const renameRoot = (tenantId: string, from: string, to: string) =>
  db.query((k) =>
    k
      .updateTable('OrgNode')
      .set({ name: to, updatedAt: sql<Date>`now()` })
      .where('tenantId', '=', tenantId)
      .where('parentId', 'is', null)
      .where('name', '=', from)
      .execute(),
  )

/**
 * Where the next unit under a parent goes. Units nobody has put in order stand
 * by name, all at nought; once somebody has, a new one goes to the end.
 */
export const nextOrderUnder = (tenantId: string, parentId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select((eb) => eb.fn.max('sortOrder').as('last'))
        .where('tenantId', '=', tenantId)
        .where('parentId', '=', parentId)
        .where('deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (Number(row?.last ?? 0) > 0 ? Number(row!.last) + 1 : 0)))

/** ids for rows that name each other, minted where every other id is */
const mintIds = (count: number) =>
  db.query((k) =>
    k
      .selectFrom(sql<{ n: number }>`generate_series(1, ${count})`.as('n'))
      .select(sql<string>`uuidv7()`.as('id'))
      .execute(),
  )

export interface NewNode {
  /** a unit that stands already, or the place in this same list of one made with it */
  readonly parent: { readonly id: string; readonly path: string; readonly depth: number } | number
  readonly orgTypeId: string
  readonly name: string
  readonly sortOrder: number
}

/** postgres binds at most 65535 values to a statement, and a row takes eight */
const AT_ONCE = 2000

/**
 * Many new units, one under another as often as not: a parent made in the same
 * breath is named by its place in the list, which has to come before its own.
 */
export const insertNodes = Effect.fn('Org.insertNodes')(function* (
  tenantId: string,
  rows: readonly NewNode[],
) {
  if (rows.length === 0) return []
  const ids = yield* mintIds(rows.length)
  const made: { id: string; parentId: string; path: string; depth: number; name: string }[] = []
  for (const [at, row] of rows.entries()) {
    const parent = typeof row.parent === 'number' ? made[row.parent]! : row.parent
    const { id } = ids[at]!
    made.push({
      id,
      parentId: parent.id,
      path: `${parent.path}.${id.replaceAll('-', '')}`,
      depth: parent.depth + 1,
      name: row.name,
    })
  }
  for (let from = 0; from < made.length; from += AT_ONCE) {
    yield* db.query((k) =>
      k
        .insertInto('OrgNode')
        .values(
          made.slice(from, from + AT_ONCE).map((node, at) => ({
            id: node.id,
            tenantId,
            parentId: node.parentId,
            orgTypeId: rows[from + at]!.orgTypeId,
            name: node.name,
            path: sql<string>`${node.path}::ltree`,
            depth: node.depth,
            sortOrder: rows[from + at]!.sortOrder,
          })),
        )
        .execute(),
    )
  }
  return made
})

/**
 * Puts the units under a parent in the order given, the ones it leaves out
 * after them as they stood; nothing given puts them back by name.
 */
export const orderChildren = (
  tenantId: string,
  parentId: string,
  childIds: readonly string[] | null,
) =>
  db.query(async (k) => {
    if (childIds === null) {
      await k
        .updateTable('OrgNode')
        .set({ sortOrder: 0, updatedAt: sql<Date>`now()` })
        .where('tenantId', '=', tenantId)
        .where('parentId', '=', parentId)
        .execute()
      return
    }
    await sql`
      update org_nodes as n set sort_order = placed.place, updated_at = now()
      from (
        select child.id, row_number() over (
          order by asked.place nulls last, child.sort_order, child.name, child.id
        ) as place
        from org_nodes as child
        left join unnest(${childIds}::uuid[]) with ordinality as asked(id, place)
          on asked.id = child.id
        where child.tenant_id = ${tenantId} and child.parent_id = ${parentId}
          and child.deleted_at is null
      ) as placed
      where n.tenant_id = ${tenantId} and n.id = placed.id`.execute(k)
  })

/**
 * The whole subtree relocated by one statement.
 *
 * The moved node takes the exact new path and parent, descendants keep their
 * tail below it, and depth shifts uniformly. Runs under the tenant lock, so
 * the path snapshot cannot go stale between validation and update.
 */
export const moveSubtree = (input: {
  tenantId: string
  nodeId: string
  newParentId: string
  oldPath: string
  newPath: string
  depthDelta: number
  sortOrder: number
}) =>
  db.query((k) =>
    sql`
      update org_nodes set
        parent_id = case when id = ${input.nodeId}::uuid then ${input.newParentId}::uuid
          else parent_id end,
        sort_order = case when id = ${input.nodeId}::uuid then ${input.sortOrder}::smallint
          else sort_order end,
        path = case
          when id = ${input.nodeId}::uuid then ${input.newPath}::ltree
          else ${input.newPath}::ltree || subpath(path, nlevel(${input.oldPath}::ltree))
        end,
        depth = depth + ${input.depthDelta},
        updated_at = now()
      where tenant_id = ${input.tenantId} and path <@ ${input.oldPath}::ltree`.execute(k),
  )
