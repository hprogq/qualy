import { Effect } from 'effect'
import { type Expression, type RawBuilder, sql } from 'kysely'

import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { type AuthorizationScope, type Principal, scopeCoverage } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { entities } from '../db/entities.ts'
import { CharterNotFound } from '../errors.ts'
import { MANAGE } from '../permissions.ts'
import { type CharterRow, charterOf } from './db.ts'

// Who may do what with a charter.
//
// Its keepers are those who hold the permission at its unit. Everybody the
// permission reaches somewhere may also read what comes to them: what the
// units above keep, and what other units offered them. One that comes to
// nobody's unit is not there for them at all.

const closure = [...orgEntities, ...entities] as const
/** the library together with the units its charters belong to */
export const shelf = Db.scope(closure)
export type Shelf = ScopedKysely<typeof closure>

export const actorOf = (as: Principal) => ({ kind: 'user', userId: as.userId }) as const

type Column = Expression<string | null>

/** the unit a charter belongs to, as columns of a query */
export interface UnitColumns {
  readonly id: Column
  readonly tenantId: Column
  readonly path: Column
}

const anchorsOf = (scope: AuthorizationScope) =>
  sql`${scope.anchors.map(({ orgNodeId }) => orgNodeId)}::uuid[]`

/** whether any of these units stands at another or under it */
export const reaches = (
  scope: AuthorizationScope,
  path: Column,
  tenantId: Column,
): RawBuilder<boolean> =>
  scope.tenantWide
    ? sql<boolean>`true`
    : sql<boolean>`exists (
        select 1 from org_nodes qualy_own
        where qualy_own.tenant_id = ${tenantId}
          and qualy_own.id = any(${anchorsOf(scope)})
          and qualy_own.path <@ ${path}
      )`

/** whether a charter was offered to somebody with this reach, by a unit that is not theirs */
export const offeredTo = (
  scope: AuthorizationScope,
  charterId: Column,
  tenantId: Column,
): RawBuilder<boolean> =>
  sql<boolean>`exists (
    select 1 from charter_shares qualy_share
    join org_nodes qualy_to on qualy_to.tenant_id = qualy_share.tenant_id
      and qualy_to.id = qualy_share.org_node_id
    where qualy_share.tenant_id = ${tenantId}
      and qualy_share.charter_id = ${charterId}
      and (${reaches(scope, sql.ref('qualy_to.path'), sql.ref('qualy_to.tenant_id'))}
        or ${scopeCoverage(scope, {
          id: sql.ref('qualy_to.id'),
          tenantId: sql.ref('qualy_to.tenant_id'),
          path: sql.ref('qualy_to.path'),
        })})
  )`

/** whether it is theirs to keep */
export const keptBy = (scope: AuthorizationScope, unit: UnitColumns): RawBuilder<boolean> =>
  scopeCoverage(scope, unit)

/** whether it is there for them: theirs to keep, of a unit above them, or offered */
export const thereFor = (
  scope: AuthorizationScope,
  charterId: Column,
  unit: UnitColumns,
): RawBuilder<boolean> =>
  sql<boolean>`(${keptBy(scope, unit)}
    or ${reaches(scope, unit.path, unit.tenantId)}
    or ${offeredTo(scope, charterId, unit.tenantId)})`

/** the editions in force that come to somebody who keeps charters somewhere, as ids */
export const editionsFor = (
  tenantId: string,
  scope: AuthorizationScope,
  /** those that hold no longer as well, for whoever asks for one by itself */
  withdrawn = false,
): RawBuilder<unknown> => sql`
  select c.current_edition_id from charters c
  join org_nodes n on n.tenant_id = c.tenant_id and n.id = c.org_node_id
  where c.tenant_id = ${tenantId} and c.current_edition_id is not null
    and (${withdrawn} or c.withdrawn_at is null)
    and ${thereFor(scope, sql.ref('c.id'), {
      id: sql.ref('n.id'),
      tenantId: sql.ref('n.tenant_id'),
      path: sql.ref('n.path'),
    })}`

/** a charter with what the reader may do with it */
export interface Seen {
  readonly charter: CharterRow
  readonly unit: { readonly id: string; readonly name: string }
  /** whether they keep it */
  readonly keeps: boolean
}

export const makeAccess = Effect.gen(function* () {
  const rbac = yield* Rbac

  /** how far they keep charters; nowhere is an answer as well */
  const reachOf = (as: Principal) => rbac.listAuthorizedScope(as, MANAGE)

  const isEmpty = (scope: AuthorizationScope) => !scope.tenantWide && scope.anchors.length === 0

  /** the library is there for whoever keeps charters anywhere */
  const requireReach = Effect.fnUntraced(function* (as: Principal) {
    const scope = yield* reachOf(as)
    if (isEmpty(scope)) return yield* new AccessDenied({ reason: 'keeps no charters' })
    return scope
  })

  const seen = Effect.fnUntraced(function* (as: Principal, charterId: string) {
    const scope = yield* reachOf(as)
    if (isEmpty(scope)) return yield* new CharterNotFound()
    const found = yield* shelf.query((k) =>
      k
        .selectFrom('Charter as c')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'c.tenantId').onRef('n.id', '=', 'c.orgNodeId'),
        )
        .select((eb) => [
          'n.id',
          'n.name',
          keptBy(scope, {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          }).as('keeps'),
        ])
        .where('c.tenantId', '=', as.tenantId)
        .where('c.id', '=', charterId)
        .where((eb) =>
          thereFor(scope, eb.ref('c.id'), {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          }),
        )
        .executeTakeFirst(),
    )
    const charter = found === undefined ? null : yield* charterOf(as.tenantId, charterId)
    if (found === undefined || charter === null) return yield* new CharterNotFound()
    const { id, name, keeps } = found
    // what has not been published is there for its keepers alone
    if (!keeps && charter.currentEditionId === null) return yield* new CharterNotFound()
    return { charter, unit: { id, name }, keeps } satisfies Seen
  })

  /** serializes a write with changes of roles and units, on the caller's connection */
  const holdTenant = (tenantId: string) =>
    shelf.query((k) =>
      k.selectFrom('Tenant').select('id').where('id', '=', tenantId).forUpdate().execute(),
    )

  /**
   * A charter somebody goes on to change, held until their transaction ends:
   * first the tenant, then the charter, and only then is it asked whether they
   * keep it.
   */
  const hold = Effect.fnUntraced(function* (as: Principal, charterId: string) {
    yield* holdTenant(as.tenantId)
    const charter = yield* charterOf(as.tenantId, charterId, true)
    if (charter === null) return yield* new CharterNotFound()
    if (!(yield* rbac.canAt(as, MANAGE, charter.orgNodeId))) {
      // one that comes to them may be read, and is said to be somebody else's
      yield* seen(as, charterId)
      return yield* new AccessDenied({ reason: 'kept by another unit' })
    }
    return charter
  })

  const requireAt = Effect.fnUntraced(function* (as: Principal, orgNodeId: string) {
    if (!(yield* rbac.canAt(as, MANAGE, orgNodeId))) {
      return yield* new AccessDenied({ reason: 'keeps no charters at this unit' })
    }
  })

  return { reachOf, isEmpty, requireReach, seen, hold, holdTenant, requireAt }
})

export type Access = Effect.Success<typeof makeAccess>
