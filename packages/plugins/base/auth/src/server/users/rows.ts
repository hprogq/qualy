import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { type AuthorizationScope, scopeCoverage } from '@qualy/rbac-contract'
import { allowedOrgTypeIds, db, type Db, livingUsersCount, userTypeGuard } from '../db.ts'
import { placementLegal } from '../placement.ts'

// People as they are read: one of them, a page of them, and where they may
// stand.

/**
 * A living user with the system flag their type carries, which every write
 * guard reads. A deleted person is not returned at all: deletion is final,
 * and to every write path the tombstone is somebody who does not exist.
 */
export const userGuard = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .select([
        'u.id',
        'u.displayName',
        'u.email',
        'u.emailVerifiedAt',
        'u.businessNo',
        'u.userTypeId',
        'u.primaryOrgNodeId',
        'u.enabled',
        'u.version',
        't.isSystem',
      ])
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .where('u.deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** whether this kind of person may stand at a unit of this type, judged from the type alone */
export const placementAllowedAtType = (tenantId: string, userTypeId: string, orgTypeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('UserType as t')
        .where('t.tenantId', '=', tenantId)
        .where('t.id', '=', userTypeId)
        .select((eb) =>
          placementLegal(
            {
              isSystem: eb.ref('t.isSystem'),
              placementMode: eb.ref('t.placementMode'),
              tenantId: eb.ref('t.tenantId'),
              id: eb.ref('t.id'),
            },
            sql<string>`${orgTypeId}::uuid`,
            sql<boolean>`false`,
          ).as('legal'),
        )
        .executeTakeFirst(),
    )
    .pipe(
      Effect.orDie,
      Effect.map((row) => row?.legal),
    )

/** the living people carrying any of these identifiers */
export const usersByBusinessNo = (tenantId: string, businessNos: readonly string[]) =>
  db.query((k) =>
    businessNos.length === 0
      ? Promise.resolve([])
      : k
          .selectFrom('User')
          .select(['id', 'businessNo', 'displayName', 'userTypeId', 'primaryOrgNodeId', 'enabled'])
          .where('tenantId', '=', tenantId)
          .where('businessNo', 'in', businessNos)
          .where('deletedAt', 'is', null)
          .execute()
          .then((rows) =>
            rows.map((row) => ({
              id: row.id,
              businessNo: row.businessNo ?? '',
              displayName: row.displayName,
              userTypeId: row.userTypeId,
              primaryOrgNodeId: row.primaryOrgNodeId,
              enabled: row.enabled,
            })),
          ),
  )

/** what a unit is called, or null where there is none */
export const orgNodeName = (tenantId: string, orgNodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('name')
        .where('tenantId', '=', tenantId)
        .where('id', '=', orgNodeId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.name ?? null))

export const orgNodeExists = (tenantId: string, orgNodeId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode')
      .select('id')
      .where('tenantId', '=', tenantId)
      .where('id', '=', orgNodeId)
      // nobody is placed at a unit that has left the structure
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/**
 * What a user row carries, and whether this caller may change it.
 *
 * One builder for the list and the single read, so the two cannot disagree
 * about which columns a caller is shown or when the row counts as manageable.
 */
const people = (k: Db, manage: AuthorizationScope) =>
  k
    .selectFrom('User as u')
    // inner joins: a living person always has both (schema check), and the
    // dead are not read here at all
    .innerJoin('UserType as t', (join) =>
      join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
    )
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
    )
    .where('u.deletedAt', 'is', null)
    .select((eb) => [
      'u.id',
      'u.businessNo',
      'u.email',
      'u.emailVerifiedAt',
      'u.displayName',
      'u.enabled',
      'u.version',
      't.id as userTypeId',
      't.code as userTypeCode',
      't.name as userTypeName',
      'n.id as primaryOrgNodeId',
      'n.name as primaryOrgNodeName',
      sql<boolean>`coalesce(${scopeCoverage(manage, {
        id: eb.ref('n.id'),
        tenantId: eb.ref('n.tenantId'),
        path: eb.ref('n.path'),
      })}, false)`.as('manageable'),
    ])

/**
 * Users of one node or of its subtree, intersected with what the caller reaches.
 *
 * The requested scope alone decided this once, which meant a bare self grant at
 * a node returned every user below it. A partial subtree is the correct answer
 * here, not an error.
 */
export const listUsers = (
  tenantId: string,
  scopes: { read: AuthorizationScope; manage: AuthorizationScope },
  input: {
    orgNodeId: string
    scope: 'self' | 'subtree'
    /** absent = both living states */
    status?: 'active' | 'disabled'
    search?: string
    /** narrows to one kind of person, which is what a picker filters by */
    userTypeId?: string
    after?: readonly string[]
    /** a numbered page: rows to skip */
    offset?: number
    /** count what matches instead of reading it */
    count?: boolean
    limit: number
  },
) =>
  db.query(async (k) => {
    let found = people(k, scopes.manage)
      .innerJoin('OrgNode as requested', (join) =>
        join
          .onRef('requested.tenantId', '=', 'u.tenantId')
          .on('requested.id', '=', input.orgNodeId),
      )
      .where('u.tenantId', '=', tenantId)
      .where((eb) =>
        eb.and([
          input.scope === 'subtree'
            ? sql<boolean>`${eb.ref('n.path')} <@ ${eb.ref('requested.path')}`
            : eb('n.id', '=', eb.ref('requested.id')),
          sql<boolean>`coalesce(${scopeCoverage(scopes.read, {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          })}, false)`,
        ]),
      )
    if (input.status !== undefined) {
      found = found.where('u.enabled', '=', input.status === 'active')
    }

    if (input.userTypeId !== undefined) {
      found = found.where('u.userTypeId', '=', input.userTypeId)
    }
    if (input.search !== undefined) {
      // wildcards in what somebody typed stay literal: unescaped, a search
      // for `%` matched every row and one for `_` matched any character
      const like = likeContains(input.search)
      // through the builder rather than one sql fragment holding an `or`: a
      // raw fragment is spliced in unparenthesised, so `and` binds tighter and
      // the clauses after it end up as alternatives to this one
      found = found.where((eb) =>
        eb.or([
          eb('u.displayName', 'ilike', like),
          sql<boolean>`coalesce(${eb.ref('u.businessNo')}, '') ilike ${like}`,
        ]),
      )
    }
    if (input.after !== undefined) {
      // the sort key in full, so a page boundary between two people sharing a
      // number (or having none) and a display name does not repeat or skip
      // either of them
      const [businessNo, name, id] = [
        input.after[0] ?? '',
        input.after[1] ?? '',
        input.after[2] ?? '',
      ]
      found = found.where(
        (eb) =>
          sql<boolean>`(coalesce(${eb.ref('u.businessNo')}, ''), ${eb.ref('u.displayName')}, ${eb.ref('u.id')}::text) > (${businessNo}, ${name}, ${id})`,
      )
    }
    // counted before the window is applied, over exactly the same filter
    if (input.count === true) {
      return {
        items: [],
        total: Number(
          (
            await found
              .clearSelect()
              .select((eb) => eb.fn.countAll<string>().as('count'))
              .executeTakeFirstOrThrow()
          ).count,
        ),
      }
    }
    const items = await found
      // by the identifier people are actually looked up by, with those who
      // have none yet first: they are the ones still waiting to be finished
      .orderBy((eb) => sql<string>`coalesce(${eb.ref('u.businessNo')}, '')`)
      .orderBy('u.displayName')
      .orderBy('u.id')
      .limit(input.limit)
      .offset(input.offset ?? 0)
      .execute()
    return { items, total: null }
  })

export type UserProjection = Effect.Success<ReturnType<typeof listUsers>>['items'][number]

/** one user, visible only through the caller's read scope */
export const oneUser = (
  tenantId: string,
  userId: string,
  scopes: { read: AuthorizationScope; manage: AuthorizationScope },
) =>
  db.query((k) =>
    people(k, scopes.manage)
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .where(
        (eb) =>
          sql<boolean>`coalesce(${scopeCoverage(scopes.read, {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          })}, false)`,
      )
      .executeTakeFirst(),
  )

/**
 * Where somebody stands, said the way an address is: school, college, class.
 *
 * The node's own name answers "which class" but never "whose", and a reader
 * meeting an unfamiliar name needs the second more than the first. Each
 * level carries its kind for the same reason: "软件2301班" is a class to
 * whoever already knows the naming, and a row of bare names to whoever does
 * not - so the page that draws the chain can say what each rung is.
 */
export const ancestryOf = (tenantId: string, orgNodeId: string, read: AuthorizationScope) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as a')
      .innerJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'a.tenantId').on('n.id', '=', orgNodeId),
      )
      .innerJoin('OrgType as t', (join) =>
        join.onRef('t.tenantId', '=', 'a.tenantId').onRef('t.id', '=', 'a.orgTypeId'),
      )
      .select(['a.id', 'a.name', 'a.depth', 't.name as orgTypeName'])
      .where('a.tenantId', '=', tenantId)
      .where(sql<boolean>`a.path @> n.path`)
      // trimmed to the reader's own reach: being allowed to read a person is
      // not being allowed to walk the organization above them
      .where((eb) =>
        scopeCoverage(read, {
          id: eb.ref('a.id'),
          tenantId: eb.ref('a.tenantId'),
          path: eb.ref('a.path'),
        }),
      )
      .orderBy('a.depth')
      .execute(),
  )

/** a person with no type is admitted by no allow-list; this id names nobody */
export const NO_TYPE = '00000000-0000-0000-0000-000000000000'

/**
 * The nodes a caller may place people at.
 *
 * These are the nodes actually inside the caller's coverage, not the anchors
 * their grants happen to sit on: a subtree grant at a college means every
 * department under it is a place a user may stand, and returning only the
 * anchor made those unreachable.
 */
export const placeableNodes = (
  tenantId: string,
  scopes: { read: AuthorizationScope; manage: AuthorizationScope },
  search: string | undefined,
  limit: number,
) =>
  db.query((k) => {
    let found = k
      .selectFrom('OrgNode as n')
      .select((eb) => [
        'n.id',
        'n.name',
        'n.depth',
        'n.orgTypeId',
        'n.sortOrder',
        // the parent, not the path: a picker needs the shape of the tree, and
        // the materialized path is the database's own addressing - handing it
        // over publishes the shape of an organization to whoever holds a leaf
        'n.parentId',
        // how many people stand here, at this node itself. A tree of names
        // with no numbers on it cannot answer "is this unit empty", which is
        // the question every reader arrives at it with - and the one that
        // decides whether a unit may be deleted.
        eb.fn
          .coalesce(
            livingUsersCount(eb.ref('n.tenantId'), 'primaryOrgNodeId', eb.ref('n.id')),
            eb.lit(0),
          )
          .as('userCount'),
        scopeCoverage(scopes.manage, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }).as('manageable'),
      ])
      .where('n.tenantId', '=', tenantId)
      .where('n.deletedAt', 'is', null)
      .where((eb) =>
        scopeCoverage(scopes.read, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }),
      )
      .orderBy('n.path')
      // one more than asked for, which is how the caller knows to say so
      .limit(limit + 1)
    if (search !== undefined) found = found.where('n.name', 'ilike', likeContains(search))
    return found.execute()
  })

/** the kinds of people there are, in their own order */
export const typesOfPeople = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType')
      .select(['id', 'name'])
      .where('tenantId', '=', tenantId)
      .orderBy('sortOrder')
      .orderBy('name')
      .execute(),
  )

/** how many living people stand right at each unit within reach, the empty ones left out */
export const headcountsWithin = (tenantId: string, read: AuthorizationScope) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
      )
      .select((eb) => ['n.id as nodeId', eb.cast<number>(eb.fn.countAll(), 'integer').as('count')])
      .where('u.tenantId', '=', tenantId)
      .where('u.deletedAt', 'is', null)
      .where((eb) =>
        scopeCoverage(read, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }),
      )
      .groupBy('n.id')
      .execute(),
  )

/**
 * Assignable types with the org types each may stand at.
 *
 * One statement so the screen can pair a person with a place without a second
 * round trip. A system type is provisioned rather than assigned, so it never
 * appears.
 */
/** the kinds of unit there are, so a picker can label and filter by them */
export const orgTypesOf = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgType')
      .select(['id', 'name'])
      .where('tenantId', '=', tenantId)
      .orderBy('name')
      .execute(),
  )

/**
 * Where one kind of person may stand, as the rule that refuses a placement
 * states it.
 *
 * The same three branches `placementLegal` decides by, read out rather than
 * decided here: a system identity stands at the root and nowhere else, a
 * type says `unrestricted` or names the kinds of unit it admits. A screen
 * that paired a person with a place from the type's policy alone had no
 * branch for the first one.
 */
export const placementPolicyOf = (tenantId: string, userTypeId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType as t')
      .select((eb) => [
        't.isSystem',
        eb.ref('t.placementMode').$castTo<'unrestricted' | 'allow-list'>().as('placementMode'),
        allowedOrgTypeIds({ tenantId: eb.ref('t.tenantId'), id: eb.ref('t.id') }).as(
          'allowedOrgTypeIds',
        ),
      ])
      .where('t.tenantId', '=', tenantId)
      .where('t.id', '=', userTypeId)
      .executeTakeFirst(),
  )

/** the kinds of people somebody may be given: in service, and not the platform's own */
export const typesToGive = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType as t')
      .select((eb) => [
        't.id',
        't.code',
        't.name',
        eb.ref('t.placementMode').$castTo<'unrestricted' | 'allow-list'>().as('placementMode'),
        allowedOrgTypeIds({ tenantId: eb.ref('t.tenantId'), id: eb.ref('t.id') }).as(
          'allowedOrgTypeIds',
        ),
      ])
      .where('t.tenantId', '=', tenantId)
      .where('t.enabled', '=', true)
      .where('t.isSystem', '=', false)
      .orderBy('t.sortOrder')
      .orderBy('t.code')
      .execute(),
  )

export type TypeRow = NonNullable<Effect.Success<ReturnType<typeof userTypeGuard>>>

export type GuardRow = NonNullable<Effect.Success<ReturnType<typeof userGuard>>>
