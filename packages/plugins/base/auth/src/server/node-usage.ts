import { Effect } from 'effect'
import type {
  NodeUsageReporter,
  TypeUsageReporter,
  UnitMoveReporter,
} from '@qualy/org-contract/plugin'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { sql } from 'kysely'
import { db } from './db.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The people standing at a unit, said to whoever is about to delete it.
//
// Only the living: a removed person is detached when their unit goes, so
// they never hold one in place. The way on is the roster of exactly that
// unit, where each of them can be moved.

const EXAMPLES = 3

export const peopleAtNode: NodeUsageReporter<Orm> = {
  id: 'auth/people',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return (tenantId, orgNodeId) =>
      withDb(
        db.query(async (k) => {
          const standing = k
            .selectFrom('User')
            .where('tenantId', '=', tenantId)
            .where('primaryOrgNodeId', '=', orgNodeId)
            .where('deletedAt', 'is', null)
          const { count } = await standing
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .executeTakeFirstOrThrow()
          const named = await standing
            .select('displayName')
            .orderBy('displayName')
            .limit(EXAMPLES)
            .execute()
          return [
            {
              kind: 'people',
              label: text(m.nodeUsage_people),
              count: Number(count),
              clearable: true,
              examples: named.map((row) => row.displayName),
              target: { pageId: 'auth/users', search: { anchor: orgNodeId, scope: 'self' } },
            },
          ]
        }),
      ).pipe(Effect.orDie)
  }),
}

/**
 * The kinds of people who may stand at a kind of unit. One that may stand
 * anywhere is among them without naming the kind, so it does not keep it.
 */
export const userTypesOfUnitType: TypeUsageReporter<Orm | Rbac> = {
  id: 'auth/user-types',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    const rbac = yield* Rbac
    return (as, orgTypeId) =>
      withDb(
        Effect.gen(function* () {
          const rows = yield* db.query((k) =>
            k
              .selectFrom('UserType as t')
              .leftJoin('UserTypeAllowedOrgType as a', (join) =>
                join
                  .onRef('a.tenantId', '=', 't.tenantId')
                  .onRef('a.userTypeId', '=', 't.id')
                  .on('a.orgTypeId', '=', orgTypeId),
              )
              .where('t.tenantId', '=', as.tenantId)
              .where('t.isSystem', '=', false)
              .where((eb) =>
                eb.or([
                  eb('t.placementMode', '=', 'unrestricted'),
                  eb('a.orgTypeId', 'is not', null),
                ]),
              )
              .select(['t.id', 't.name', 'a.orgTypeId as named'])
              .orderBy('t.sortOrder')
              .orderBy('t.name')
              .execute(),
          )
          const held = rows.filter((row) => row.named !== null).length
          return [
            {
              kind: 'user-types',
              label: text(m.typeUsage_userTypes),
              held,
              blocking: text(m.typeUsage_userTypesHold, { count: held }),
              items: (yield* rbac.hasPermission(as, 'auth.user-type.read'))
                ? rows.map((row) => ({ id: row.id, name: row.name, holds: row.named !== null }))
                : null,
              target: { pageId: 'auth/user-types' },
            },
          ]
        }),
      ).pipe(Effect.orDie)
  }),
}

/** the people who go along when units move: they stay at theirs, wherever it stands */
export const peopleInMove: UnitMoveReporter<Orm> = {
  id: 'auth/people',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return (tenantId, { nodeIds }) =>
      withDb(
        db.query(async (k) => {
          const { count } = await k
            .selectFrom('User as u')
            .innerJoin('OrgNode as n', (join) =>
              join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
            )
            .where('u.tenantId', '=', tenantId)
            .where('u.deletedAt', 'is', null)
            .where((eb) =>
              eb.exists(
                eb
                  .selectFrom('OrgNode as moved')
                  .select('moved.id')
                  .where('moved.tenantId', '=', tenantId)
                  .where('moved.id', 'in', nodeIds)
                  .where(sql<boolean>`${eb.ref('n.path')} <@ ${sql.ref('moved.path')}`),
              ),
            )
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .executeTakeFirstOrThrow()
          return Number(count) === 0
            ? []
            : [
                {
                  kind: 'people',
                  order: 10,
                  label: text(m.unitMove_people),
                  lines: [
                    { said: text(m.unitMove_peopleSays, { count: Number(count) }), names: [] },
                  ],
                },
              ]
        }),
      ).pipe(Effect.orDie)
  }),
}
