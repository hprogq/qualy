import { Effect } from 'effect'
import type {
  NodeUsageReporter,
  TypeUsageReporter,
  UnitMoveReporter,
} from '@qualy/org-contract/plugin'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { sql } from 'kysely'
import { db, inForce } from './db.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The duties held over a unit, said to whoever is about to delete it.
//
// Two kinds, because they are dealt with differently. A grant in force can
// be withdrawn, and then it stops being one. A withdrawn, expired or not-yet-active grant is retained history -
// who held what over this unit, and until when - and history keeps the unit:
// it is reported so the reader is told why a unit with nothing visible on it
// still cannot go, rather than left to look for a holder who is not there.

const EXAMPLES = 3

export const grantsAtNode: NodeUsageReporter<Orm> = {
  id: 'rbac/grants',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return (tenantId, orgNodeId) =>
      withDb(
        db.query(async (k) => {
          const held = k
            .selectFrom('RoleGrant as g')
            .innerJoin('Role as r', (join) =>
              join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
            )
            .innerJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'g.tenantId').onRef('u.id', '=', 'g.userId'),
            )
            .where('g.tenantId', '=', tenantId)
            .where('g.orgNodeId', '=', orgNodeId)
          const standing = held.where((eb) =>
            inForce({
              revokedAt: eb.ref('g.revokedAt'),
              validFrom: eb.ref('g.validFrom'),
              validUntil: eb.ref('g.validUntil'),
            }),
          )
          const history = held.where((eb) =>
            eb.not(
              inForce({
                revokedAt: eb.ref('g.revokedAt'),
                validFrom: eb.ref('g.validFrom'),
                validUntil: eb.ref('g.validUntil'),
              }),
            ),
          )
          const countOf = async (live: boolean) =>
            Number(
              (
                await (live ? standing : history)
                  .select((eb) => eb.fn.countAll<string>().as('count'))
                  .executeTakeFirstOrThrow()
              ).count,
            )
          const named = await standing
            .select(['r.name as roleName', 'u.displayName', 'u.id as userId'])
            .orderBy('u.displayName')
            .limit(EXAMPLES)
            .execute()
          return [
            {
              kind: 'grants',
              label: text(m.nodeUsage_grants),
              count: await countOf(true),
              clearable: true,
              examples: named.map((row) => `${row.displayName} ${row.roleName}`),
              // one holder's grants are withdrawn on their own record
              ...(named[0] === undefined
                ? {}
                : {
                    target: {
                      pageId: 'rbac/user-role-grants',
                      params: { userId: named[0].userId },
                    },
                  }),
            },
            {
              kind: 'grant-history',
              label: text(m.nodeUsage_grantHistory),
              count: await countOf(false),
              clearable: false,
              examples: [],
            },
          ]
        }),
      ).pipe(Effect.orDie)
  }),
}

/**
 * The roles that may be held over a kind of unit. One that may be held
 * anywhere is among them without naming the kind, so it does not keep it.
 */
export const rolesOfUnitType: TypeUsageReporter<Orm | Rbac> = {
  id: 'rbac/roles',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    const rbac = yield* Rbac
    return (as, orgTypeId) =>
      withDb(
        Effect.gen(function* () {
          const rows = yield* db.query((k) =>
            k
              .selectFrom('Role as r')
              .leftJoin('RoleAllowedOrgType as a', (join) =>
                join
                  .onRef('a.tenantId', '=', 'r.tenantId')
                  .onRef('a.roleId', '=', 'r.id')
                  .on('a.orgTypeId', '=', orgTypeId),
              )
              .where('r.tenantId', '=', as.tenantId)
              .where('r.kind', '=', 'org')
              .where((eb) =>
                eb.or([eb('r.anchorMode', '=', 'unrestricted'), eb('a.orgTypeId', 'is not', null)]),
              )
              .select(['r.id', 'r.name', 'a.orgTypeId as named'])
              .orderBy('r.name')
              .execute(),
          )
          const held = rows.filter((row) => row.named !== null).length
          return [
            {
              kind: 'roles',
              label: text(m.typeUsage_roles),
              held,
              blocking: text(m.typeUsage_rolesHold, { count: held }),
              items: (yield* rbac.hasPermission(as, 'iam.role.read'))
                ? rows.map((row) => ({ id: row.id, name: row.name, holds: row.named !== null }))
                : null,
              target: { pageId: 'rbac/roles', search: { tab: 'who' } },
            },
          ]
        }),
      ).pipe(Effect.orDie)
  }),
}

/**
 * The duties that stop reaching units when they move, and those that begin:
 * what is held from above, over a unit and everything under it, by whoever is
 * above on one side and not on the other. A duty held at the units themselves
 * goes with them and is not said.
 */
export const grantsInMove: UnitMoveReporter<Orm> = {
  id: 'rbac/grants',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return (tenantId, { nodeIds, toParentId }) =>
      withDb(
        db.query(async (k) => {
          const rows = await k
            .selectFrom('RoleGrant as g')
            .innerJoin('Role as r', (join) =>
              join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
            )
            .innerJoin('OrgNode as n', (join) =>
              join.onRef('n.tenantId', '=', 'g.tenantId').onRef('n.id', '=', 'g.orgNodeId'),
            )
            .where('g.tenantId', '=', tenantId)
            .where('g.coverage', '=', 'subtree')
            .where('g.resourceId', 'is', null)
            .where('r.status', '=', 'active')
            .where((eb) =>
              inForce({
                revokedAt: eb.ref('g.revokedAt'),
                validFrom: eb.ref('g.validFrom'),
                validUntil: eb.ref('g.validUntil'),
              }),
            )
            .leftJoin('OrgNode as over', (join) =>
              join.onRef('over.tenantId', '=', 'n.tenantId').onRef('over.id', '=', 'n.parentId'),
            )
            .select((eb) => [
              'n.id as at',
              'n.name as unit',
              'over.name as above',
              'r.name as role',
              'n.depth',
              eb
                .exists(
                  eb
                    .selectFrom('OrgNode as moved')
                    .select('moved.id')
                    .where('moved.tenantId', '=', tenantId)
                    .where('moved.id', 'in', nodeIds)
                    .whereRef('moved.id', '!=', 'n.id')
                    .where(sql<boolean>`${eb.ref('n.path')} @> ${sql.ref('moved.path')}`),
                )
                .as('before'),
              eb
                .exists(
                  eb
                    .selectFrom('OrgNode as into')
                    .select('into.id')
                    .where('into.tenantId', '=', tenantId)
                    .where('into.id', '=', toParentId)
                    .where(sql<boolean>`${eb.ref('n.path')} @> ${sql.ref('into.path')}`),
                )
                .as('after'),
            ])
            .distinct()
            .orderBy('n.depth')
            .orderBy('n.name')
            .orderBy('r.name')
            .execute()
          // a name two of these units have is told with the one above each
          const alike = new Set(
            rows
              .filter(({ unit, at }) => rows.some((one) => one.unit === unit && one.at !== at))
              .map(({ unit }) => unit),
          )
          const named = (some: typeof rows) =>
            some.map(({ unit, above, role }) =>
              text(m.unitMove_roleAt, {
                unit: alike.has(unit) && above !== null ? `${above} / ${unit}` : unit,
                role,
              }),
            )
          const stops = rows.filter((row) => row.before && !row.after)
          const begins = rows.filter((row) => !row.before && row.after)
          return [
            {
              kind: 'grants',
              order: 20,
              label: text(m.unitMove_grants),
              lines:
                stops.length + begins.length === 0
                  ? [{ said: text(m.unitMove_grantsSame), names: [] }]
                  : [
                      ...(stops.length === 0
                        ? []
                        : [{ said: text(m.unitMove_grantsStop), names: named(stops) }]),
                      ...(begins.length === 0
                        ? []
                        : [{ said: text(m.unitMove_grantsBegin), names: named(begins) }]),
                    ],
            },
          ]
        }),
      ).pipe(Effect.orDie)
  }),
}
