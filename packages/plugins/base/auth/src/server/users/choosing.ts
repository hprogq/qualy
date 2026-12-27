import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { unitsAsRead } from '@qualy/org-contract'
import { type AuthorizationScope, type Principal, scopeCoverage } from '@qualy/rbac-contract'
import { MAX_NAMED } from '../../api/people.ts'
import { db, type Db } from '../db.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { orgTypesOf } from './rows.ts'

// People as they are chosen for something, within whatever the caller may
// read. Counting and naming are of people in service; looking for somebody
// finds the others as well, so that a page can say why they cannot be chosen.

/** as many people as are listed at one time */
const LISTED = 100

/** living people the caller may read, each with the unit they stand at */
const within = (k: Db, tenantId: string, read: AuthorizationScope) =>
  k
    .selectFrom('User as u')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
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

const uuids = (ids: readonly string[]) => sql<string>`any(${[...ids]}::uuid[])`

const unitsWithin = (tenantId: string, read: AuthorizationScope) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .select(['n.id', 'n.name', 'n.parentId', 'n.sortOrder', 'n.orgTypeId'])
      .where('n.tenantId', '=', tenantId)
      .where('n.deletedAt', 'is', null)
      .where((eb) =>
        scopeCoverage(read, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }),
      )
      .execute(),
  )

const countsWithin = (tenantId: string, read: AuthorizationScope) =>
  db.query((k) =>
    within(k, tenantId, read)
      .where('u.enabled', '=', true)
      .select((eb) => [
        'n.id as unitId',
        eb.ref('u.userTypeId').$notNull().as('userTypeId'),
        eb.cast<number>(eb.fn.countAll(), 'integer').as('many'),
      ])
      .groupBy(['n.id', 'u.userTypeId'])
      .execute(),
  )

const typesOfPeople = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType')
      .select(['id', 'name'])
      .where('tenantId', '=', tenantId)
      .orderBy('sortOrder')
      .orderBy('name')
      .execute(),
  )

const peopleFound = (
  tenantId: string,
  read: AuthorizationScope,
  sought: {
    readonly unitId?: string | undefined
    readonly search?: string | undefined
    readonly userTypeIds?: readonly string[] | undefined
    readonly numbers?: readonly string[] | undefined
  },
  limit: number,
) =>
  db.query((k) => {
    let found = within(k, tenantId, read)
    if (sought.unitId !== undefined) found = found.where('n.id', '=', sought.unitId)
    if (sought.userTypeIds !== undefined) {
      found = found.where('u.userTypeId', '=', uuids(sought.userTypeIds))
    }
    if (sought.numbers !== undefined) {
      found = found.where('u.businessNo', '=', sql<string>`any(${[...sought.numbers]}::text[])`)
    }
    if (sought.search !== undefined) {
      const like = likeContains(sought.search)
      found = found.where((eb) =>
        eb.or([eb('u.displayName', 'ilike', like), eb('u.businessNo', 'ilike', like)]),
      )
    }
    return found
      .select((eb) => [
        'u.id',
        'u.displayName',
        'u.businessNo',
        'n.id as unitId',
        eb.ref('u.userTypeId').$notNull().as('userTypeId'),
        'u.enabled',
        sql<number>`count(*) over ()::int`.as('many'),
      ])
      .orderBy('u.businessNo', (order) => order.asc().nullsLast())
      .orderBy('u.displayName')
      .orderBy('u.id')
      .limit(limit)
      .execute()
  })

type Found = Effect.Success<ReturnType<typeof peopleFound>>[number]
const personOf = ({ id, displayName, businessNo, unitId, userTypeId, enabled }: Found) => ({
  id,
  displayName,
  businessNo,
  unitId,
  userTypeId,
  status: enabled ? ('active' as const) : ('disabled' as const),
})

export interface NamedUnits {
  readonly units: readonly { readonly unitId: string; readonly whole: boolean }[]
  /** people let go of again */
  readonly except: readonly string[]
  readonly userTypeIds?: readonly string[] | undefined
}

const peopleNamed = (
  tenantId: string,
  read: AuthorizationScope,
  { units, except, userTypeIds }: NamedUnits,
) =>
  db.query((k) => {
    const of = (whole: boolean) =>
      units.filter((unit) => unit.whole === whole).map(({ unitId }) => unitId)
    let named = within(k, tenantId, read)
      .where('u.enabled', '=', true)
      .where((eb) => eb.not(eb('u.id', '=', uuids(except))))
      .where((eb) =>
        eb.or([
          eb('n.id', '=', uuids(of(false))),
          eb.exists(
            eb
              .selectFrom('OrgNode as top')
              .select('top.id')
              .whereRef('top.tenantId', '=', 'n.tenantId')
              .where('top.id', '=', uuids(of(true)))
              .where((inner) => sql<boolean>`${inner.ref('n.path')} <@ ${inner.ref('top.path')}`),
          ),
        ]),
      )
    if (userTypeIds !== undefined) named = named.where('u.userTypeId', '=', uuids(userTypeIds))
    return named
      .select(['u.id', sql<number>`count(*) over ()::int`.as('many')])
      .orderBy('u.id')
      .limit(MAX_NAMED)
      .execute()
  })

export const makePeopleChoosing = (
  { withDb }: Pick<UsersDeps, 'withDb'>,
  { scopes, readable }: UsersAuthority,
) => {
  /** what the caller may read, or null where that is nobody */
  const reachOf = (principal: Principal) =>
    Effect.map(scopes(principal), (held) => (readable(held) ? held.read : null))
  return {
    /** the units people may be chosen at, with how many of each kind there are at each */
    unitsToChooseFrom: Effect.fn('Iam.users.unitsToChooseFrom')(function* (
      principal: Principal,
      locale: SupportedLocale,
    ) {
      const read = yield* reachOf(principal)
      if (read === null) return null
      const { tenantId } = principal
      return yield* withDb(
        Effect.gen(function* () {
          const at = new Map<string, { userTypeId: string; many: number }[]>()
          for (const { unitId, ...count } of yield* countsWithin(tenantId, read)) {
            at.set(unitId, [...(at.get(unitId) ?? []), count])
          }
          return {
            units: unitsAsRead(yield* unitsWithin(tenantId, read), locale).map(
              ({ id, name, parentId, orgTypeId }) => ({
                id,
                name,
                parentId,
                orgTypeId,
                people: at.get(id) ?? [],
              }),
            ),
            userTypes: yield* typesOfPeople(tenantId),
            orgTypes: yield* orgTypesOf(tenantId),
          }
        }).pipe(Effect.orDie),
      )
    }),

    findPeople: Effect.fn('Iam.users.findPeople')(function* (
      principal: Principal,
      sought: {
        readonly unitId?: string | undefined
        readonly search?: string | undefined
        readonly userTypeIds?: readonly string[] | undefined
      },
    ) {
      const read = yield* reachOf(principal)
      if (read === null) return null
      const rows = yield* withDb(
        peopleFound(principal.tenantId, read, sought, LISTED).pipe(Effect.orDie),
      )
      return { people: rows.map(personOf), many: rows[0]?.many ?? 0 }
    }),

    /** the people with these numbers, in the order they were given, and the numbers nobody has */
    findPeopleByNumber: Effect.fn('Iam.users.findPeopleByNumber')(function* (
      principal: Principal,
      given: readonly string[],
    ) {
      const read = yield* reachOf(principal)
      if (read === null) return null
      const numbers = [...new Set(given)]
      const rows = yield* withDb(
        peopleFound(principal.tenantId, read, { numbers }, numbers.length).pipe(Effect.orDie),
      )
      const byNumber = new Map(rows.map((row) => [row.businessNo, personOf(row)]))
      return {
        people: numbers.flatMap((number) => byNumber.get(number) ?? []),
        missing: numbers.filter((number) => !byNumber.has(number)),
      }
    }),

    /** who the units come to */
    namePeople: Effect.fn('Iam.users.namePeople')(function* (
      principal: Principal,
      asked: NamedUnits,
    ) {
      const read = yield* reachOf(principal)
      if (read === null) return null
      const rows = yield* withDb(peopleNamed(principal.tenantId, read, asked).pipe(Effect.orDie))
      return { userIds: rows.map(({ id }) => id), many: rows[0]?.many ?? 0 }
    }),
  }
}
