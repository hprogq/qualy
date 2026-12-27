import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { BadRequest, likeContains, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { type AuthorizationScope, type Principal, scopeCoverage } from '@qualy/rbac-contract'
import type { HeldRole } from '@qualy/rbac-contract/effect'
import { type Narrowing, narrowingsOf, orderOf, type TableOrder } from '@qualy/table'
import { inWrittenOrder, readTable, type StandingColumn } from '@qualy/table/read'
import { db, type Db } from '../db.ts'
import { makeWaysIn, stateOf, type WayIn } from '../ways-in.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { typesOfPeople } from './rows.ts'

// People as a table: everybody a reader may read, narrowed and put in order by
// what is said of them, with what every column holds of the rest.

/** as many rows as a page holds */
const ROWS = 50
export const READING = { isolation: 'repeatable read', readOnly: true } as const
/** by their number, as an organization files people */
const BY_NUMBER: TableOrder = { column: 'name', down: false }

export interface PeopleScope {
  readonly tenantId: string
  readonly read: AuthorizationScope
  readonly search: string
  /** only people with these numbers; null for whoever there is */
  readonly numbers: readonly string[] | null
  readonly ways: readonly WayIn[]
}

const peopleIn = (k: Db, { tenantId, read, search, numbers, ways }: PeopleScope) => {
  const sought = search.trim()
  const like = likeContains(sought)
  return (
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .innerJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
      )
      // when each of them last came in, gathered once and not asked person by person
      .leftJoin(
        (eb) =>
          eb
            .selectFrom('SignInEvent as e')
            .select((row) => ['e.userId as who', row.fn.max('e.occurredAt').as('came')])
            .where('e.tenantId', '=', tenantId)
            .where('e.outcome', '=', 'success')
            .groupBy('e.userId')
            .as('last'),
        (join) => join.onRef('last.who', '=', 'u.id'),
      )
      .where('u.tenantId', '=', tenantId)
      .where('u.deletedAt', 'is', null)
      .where((eb) =>
        scopeCoverage(read, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }),
      )
      .$if(sought !== '', (q) =>
        q.where((eb) =>
          eb.or([
            eb('u.displayName', 'ilike', like),
            eb('u.businessNo', 'ilike', like),
            eb('u.email', 'ilike', like),
          ]),
        ),
      )
      .$if(numbers !== null, (q) =>
        q.where('u.businessNo', '=', sql<string>`any(${[...(numbers ?? [])]}::text[])`),
      )
      .select((eb) => [
        'u.id as id',
        sql<string>`${sql.ref('u.id')}::text`.as('person'),
        'n.path as place',
        sql<number>`0`.as('since'),
        'u.displayName as called',
        // whoever has no number stands after the ones who do
        sql<string>`concat(coalesce(${sql.ref('u.business_no')}, '~'), ' ', ${sql.ref('u.display_name')})`.as(
          'filed',
        ),
        sql<string>`${sql.ref('n.id')}::text`.as('unit'),
        sql<string>`${sql.ref('n.path')}::text`.as('way'),
        sql<string>`${sql.ref('n.org_type_id')}::text`.as('sort'),
        sql<string>`${sql.ref('t.id')}::text`.as('type'),
        sql<number | null>`extract(epoch from ${sql.ref('last.came')})`.as('came'),
        stateOf(
          {
            id: eb.ref('u.id'),
            tenantId: eb.ref('u.tenantId'),
            userTypeId: eb.ref('u.userTypeId'),
            email: eb.ref('u.email'),
            businessNo: eb.ref('u.businessNo'),
            enabled: eb.ref('u.enabled'),
          },
          ways,
          sql<boolean>`${sql.ref('last.came')} is not null`,
        ).as('stands'),
      ])
  )
}

const COLUMNS: readonly StandingColumn[] = [
  { key: 'name', kind: 'person', said: sql<string>`b.called`, rank: sql<string>`b.filed` },
  { key: 'unit', kind: 'unit', said: sql<string>`b.unit`, rank: sql<string>`b.way` },
  /** what kind of unit it is, for a page that leads to people by it */
  { key: 'kind', kind: 'choice', said: sql<string>`b.sort` },
  { key: 'last', kind: 'moment', size: sql<number | null>`b.came` },
]
const FEW_FIRST = ['shut', 'active', 'never', 'disabled'] as const

export const PEOPLE_COLUMNS: ReadonlySet<string> = new Set([
  ...COLUMNS.map(({ key }) => key),
  'type',
  'role',
  'state',
])

/** a page of the people, and what each column holds */
const readPeople = async (
  k: Db,
  scope: PeopleScope,
  asked: {
    readonly narrowings: readonly Narrowing[]
    readonly order: TableOrder
    readonly page: number
    readonly limit: number
    readonly focus: string | null
    readonly under: RawBuilder<boolean> | null
    readonly held: readonly HeldRole[]
    /** the kinds of people in their own order */
    readonly types: readonly string[]
  },
) => {
  await inWrittenOrder(k)
  const { held, types, ...rest } = asked
  return readTable(k, {
    ...rest,
    rows: sql`${peopleIn(k, scope)}`,
    standing: [
      ...COLUMNS,
      { key: 'type', kind: 'choice', said: sql<string>`b.type`, options: types },
      { key: 'state', kind: 'state', said: sql<string>`b.stands`, options: FEW_FIRST },
    ],
    // somebody may hold several roles, and most hold none
    found: {
      columns: [{ key: 'role', kind: 'state' }],
      before: sql`held_ as materialized (
        select * from unnest(${held.map(({ userId }) => userId)}::uuid[],
                             ${held.map(({ roleId }) => roleId)}::text[],
                             ${held.map(({ roleName }) => roleName)}::text[]) as h (who, role, called)
      ),`,
      lines: sql`
        select b.id, 'role'::text as col, h.role as said, null::float8 as size, h.called as rank,
               null::text as was
          from rows_ b left join held_ h on h.who = b.id`,
    },
    told: [],
  })
}

/** the people themselves, as a line of the table says them */
const peopleOf = (
  k: Db,
  tenantId: string,
  ids: readonly string[],
  manage: AuthorizationScope,
  ways: readonly WayIn[],
) =>
  k
    .selectFrom('User as u')
    .innerJoin('UserType as t', (join) =>
      join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
    )
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
    )
    .where('u.tenantId', '=', tenantId)
    .where('u.id', '=', sql<string>`any(${[...ids]}::uuid[])`)
    .select((eb) => {
      const came = eb
        .selectFrom('SignInEvent as e')
        .select((row) => row.fn.max('e.occurredAt').as('at'))
        .whereRef('e.tenantId', '=', 'u.tenantId')
        .whereRef('e.userId', '=', 'u.id')
        .where('e.outcome', '=', 'success')
      return [
        'u.id',
        'u.displayName',
        'u.businessNo',
        'u.email',
        'n.id as unitId',
        'n.name as unitName',
        't.id as typeId',
        't.name as typeName',
        't.isSystem as isSystem',
        came.as('lastSignInAt'),
        stateOf(
          {
            id: eb.ref('u.id'),
            tenantId: eb.ref('u.tenantId'),
            userTypeId: eb.ref('u.userTypeId'),
            email: eb.ref('u.email'),
            businessNo: eb.ref('u.businessNo'),
            enabled: eb.ref('u.enabled'),
          },
          ways,
        ).as('state'),
        scopeCoverage(manage, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }).as('manageable'),
      ]
    })
    .execute()

/** whom a page, or a file, is asked for */
export interface SoughtPeople {
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly numbers?: string | undefined
  readonly filter?: string | undefined
  readonly sort?: string | undefined
}
export interface AskedPeople extends SoughtPeople {
  readonly focus?: string | undefined
  readonly page?: string | undefined
  readonly limit?: string | undefined
}

/**
 * What somebody asks for of the people they may read: null where they may read
 * nobody at all. The rest is read inside one snapshot, by `opened`.
 */
export const makePeopleSought = Effect.fn('Iam.users.makePeopleSought')(function* (
  { rbac }: UsersDeps,
  { scopes, readable }: UsersAuthority,
) {
  const waysIn = yield* makeWaysIn
  return Effect.fn('Iam.users.sought')(function* (principal: Principal, asked: SoughtPeople) {
    const { tenantId } = principal
    const scope = yield* scopes(principal)
    if (!readable(scope)) return null
    const narrowings = narrowingsOf(asked.filter, PEOPLE_COLUMNS)
    if (narrowings === null) return yield* new BadRequest({ message: 'not a filter' })
    const numbers = (asked.numbers ?? '')
      .split(',')
      .map((number) => number.trim())
      .filter((number) => number !== '')
    const held = yield* rbac.listHeldRoles(tenantId, scope.read)
    const rolesOf = new Map<string, { id: string; name: string }[]>()
    for (const { userId, roleId, roleName } of held) {
      const role = { id: roleId, name: roleName }
      const roles = rolesOf.get(userId)
      if (roles === undefined) rolesOf.set(userId, [role])
      else roles.push(role)
    }
    return {
      scope,
      numbers,
      held,
      rolesOf: (userId: string): readonly { id: string; name: string }[] =>
        rolesOf.get(userId) ?? [],
      opened: Effect.gen(function* () {
        const ways = yield* waysIn(tenantId)
        const types = yield* typesOfPeople(tenantId)
        const sought: PeopleScope = {
          tenantId,
          read: scope.read,
          search: asked.search ?? '',
          numbers: numbers.length === 0 ? null : numbers,
          ways,
        }
        return {
          sought,
          page: (window: { page: number; limit: number; focus: string | null }) =>
            db.query((k) =>
              readPeople(k, sought, {
                ...window,
                narrowings,
                order: orderOf(asked.sort, PEOPLE_COLUMNS, BY_NUMBER),
                under:
                  asked.unitId === undefined
                    ? null
                    : sql<boolean>`place <@ (select u.path from org_nodes u
                        where u.tenant_id = ${tenantId} and u.id = ${asked.unitId}::uuid)`,
                held,
                types: types.map(({ id }) => id),
              }),
            ),
          people: (ids: readonly string[]) =>
            ids.length === 0
              ? Effect.succeed([])
              : Effect.map(
                  db.query((k) => peopleOf(k, tenantId, ids, scope.manage, ways)),
                  (rows) => {
                    const byId = new Map(rows.map((row) => [row.id, row]))
                    return ids.flatMap((id) => byId.get(id) ?? [])
                  },
                ),
        }
      }),
    }
  })
})
export type PeopleSought = Effect.Success<ReturnType<typeof makePeopleSought>>

/** when somebody last came in, as the wire and a file take it */
export const cameAt = (at: Date | string | null) =>
  at === null ? null : new Date(at).toISOString()

export const makePeopleTable = ({ withDb }: UsersDeps, seek: PeopleSought) => ({
  /** a page of the people the caller may read, and what the columns hold of all of them */
  table: Effect.fn('Iam.users.table')(function* (principal: Principal, asked: AskedPeople) {
    const { tenantId } = principal
    const found = yield* seek(principal, asked)
    if (found === null) return null
    const { numbers, held, rolesOf } = found
    const limit = pageSize(asked.limit, ROWS)
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const { sought, page: read, people } = yield* found.opened
          const page = yield* read({
            page: pageNumber(asked.page),
            limit,
            focus: asked.focus ?? null,
          })
          const units = yield* db.query((k) =>
            k
              .selectFrom('OrgNode')
              .select(['id', 'path'])
              .where('tenantId', '=', tenantId)
              .where(
                'path',
                '=',
                sql<string>`any(${page.places.map(({ place }) => place)}::ltree[])`,
              )
              .execute(),
          )
          const unitAt = new Map(units.map(({ id, path }) => [path, id]))
          const known = new Set(
            numbers.length === 0
              ? []
              : (yield* db.query((k) =>
                  peopleIn(k, { ...sought, search: '' })
                    .clearSelect()
                    .select('u.businessNo as number')
                    .execute(),
                )).map(({ number }) => number),
          )
          const rows = yield* people(page.rows.map(({ id }) => id))
          return {
            total: page.total,
            page: page.page,
            pageSize: limit,
            facts: page.facts,
            firstId: page.firstId,
            at: page.at,
            items: rows.map((row) => ({
              id: row.id,
              displayName: row.displayName,
              businessNo: row.businessNo,
              email: row.email,
              unit: { id: row.unitId, name: row.unitName },
              userType: { id: row.typeId, name: row.typeName },
              roles: rolesOf(row.id),
              lastSignInAt: cameAt(row.lastSignInAt),
              state: row.state,
              manageable: row.manageable === true && !row.isSystem,
            })),
            /** how many the other columns let through at each unit, whichever is chosen */
            units: page.places.flatMap(({ place, many }) => {
              const id = unitAt.get(place)
              return id === undefined ? [] : [{ id, many }]
            }),
            roles: [...new Map(held.map(({ roleId, roleName }) => [roleId, roleName]))].map(
              ([id, name]) => ({ id, name }),
            ),
            /** the numbers asked for that nobody within reach has */
            missing: numbers.filter((number) => !known.has(number)),
          }
        }),
        READING,
      ),
    ).pipe(Effect.catchTag('QueryFailed', Effect.die))
  }),
})
