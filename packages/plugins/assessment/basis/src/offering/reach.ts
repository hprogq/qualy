import { type RawBuilder, sql } from 'kysely'
import { type AuthorizationScope, scopeCoverage } from '@qualy/rbac-contract'
import { keptBy, reaches, type UnitColumns } from '../charters/access.ts'

// Who something of the library is there for: whoever keeps what its unit
// keeps, whoever is under that unit, and whoever it was offered to.
//
// It is the same for everything that is kept at a unit and offered to
// others. What differs is where its offers are written down.

type Column = Parameters<typeof keptBy>[1]['id']

/**
 * `offers` is a query of three columns: `tenant_id`, `what` was offered, and
 * the `org_node_id` it was offered to.
 */
export const reachOver = (offers: RawBuilder<unknown>) => {
  /** offered to somebody with this reach, by a unit that is not theirs */
  const offeredTo = (
    scope: AuthorizationScope,
    what: Column,
    tenantId: Column,
  ): RawBuilder<boolean> =>
    sql<boolean>`exists (
      select 1 from (${offers}) qualy_offer
      join org_nodes qualy_to on qualy_to.tenant_id = qualy_offer.tenant_id
        and qualy_to.id = qualy_offer.org_node_id
      where qualy_offer.tenant_id = ${tenantId}
        and qualy_offer.what = ${what}
        and (${reaches(scope, sql.ref('qualy_to.path'), sql.ref('qualy_to.tenant_id'))}
          or ${scopeCoverage(scope, {
            id: sql.ref('qualy_to.id'),
            tenantId: sql.ref('qualy_to.tenant_id'),
            path: sql.ref('qualy_to.path'),
          })})
    )`

  const above = (scope: AuthorizationScope, unit: UnitColumns): RawBuilder<boolean> =>
    reaches(scope, unit.path, unit.tenantId)

  return {
    offeredTo,

    /** theirs to keep, of a unit above them, or offered */
    thereFor: (scope: AuthorizationScope, what: Column, unit: UnitColumns): RawBuilder<boolean> =>
      sql<boolean>`(${keptBy(scope, unit)}
        or ${above(scope, unit)}
        or ${offeredTo(scope, what, unit.tenantId)})`,

    /** there for them only because another unit offered it */
    offeredOnly: (
      scope: AuthorizationScope,
      what: Column,
      unit: UnitColumns,
    ): RawBuilder<boolean> =>
      scope.tenantWide
        ? sql<boolean>`false`
        : sql<boolean>`(${offeredTo(scope, what, unit.tenantId)}
            and not ${keptBy(scope, unit)}
            and not ${above(scope, unit)})`,

    /** of a unit one of these stands at or under, or offered to such a unit: what a round may go by */
    comesTo: (units: readonly string[], what: Column, unit: UnitColumns): RawBuilder<boolean> =>
      sql<boolean>`exists (
        select 1 from org_nodes qualy_at
        where qualy_at.tenant_id = ${unit.tenantId}
          and qualy_at.id = any(${[...units]}::uuid[])
          and (qualy_at.path <@ ${unit.path} or exists (
            select 1 from (${offers}) qualy_offer
            join org_nodes qualy_to on qualy_to.tenant_id = qualy_offer.tenant_id
              and qualy_to.id = qualy_offer.org_node_id
            where qualy_offer.tenant_id = ${unit.tenantId}
              and qualy_offer.what = ${what}
              and qualy_at.path <@ qualy_to.path))
      )`,
  }
}
