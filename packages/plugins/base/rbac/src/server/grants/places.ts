import { Effect } from 'effect'
import { sql } from 'kysely'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { unitsAsRead } from '@qualy/org-contract'
import { scopeCoverage } from '@qualy/rbac-contract'
import { admitsOrgType, db } from '../db.ts'
import { RoleNotFound } from '../errors.ts'
import type { GrantsDeps } from './deps.ts'
import type { GrantScope } from './rows.ts'
import { heldRoleIds, roleForGrant } from './rows.ts'

// Where somebody may give a role, asked before they do.

const unitsToGiveAt = (tenantId: string, roleId: string, manage: GrantScope['manage']) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .innerJoin('Role as r', (join) =>
        join.onRef('r.tenantId', '=', 'n.tenantId').on('r.id', '=', roleId),
      )
      .innerJoin('OrgType as t', (join) =>
        join.onRef('t.tenantId', '=', 'n.tenantId').onRef('t.id', '=', 'n.orgTypeId'),
      )
      .select((eb) => [
        'n.id',
        'n.name',
        'n.parentId',
        'n.sortOrder',
        't.name as orgTypeName',
        admitsOrgType(
          {
            tenantId: eb.ref('r.tenantId'),
            id: eb.ref('r.id'),
            eligibilityMode: eb.ref('r.eligibilityMode'),
            anchorMode: eb.ref('r.anchorMode'),
          },
          eb.ref('n.orgTypeId'),
        )
          .$castTo<boolean>()
          .as('fits'),
      ])
      .where('n.tenantId', '=', tenantId)
      .where('n.deletedAt', 'is', null)
      .where((eb) =>
        scopeCoverage(manage, {
          id: eb.ref('n.id'),
          tenantId: eb.ref('n.tenantId'),
          path: eb.ref('n.path'),
        }),
      )
      .execute(),
  )

/** the units from the top of the organization down to somebody's own, each with its kind */
const unitsDownTo = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('OrgNode as own', (join) =>
        join.onRef('own.tenantId', '=', 'u.tenantId').onRef('own.id', '=', 'u.primaryOrgNodeId'),
      )
      .innerJoin('OrgNode as n', (join) =>
        join
          .onRef('n.tenantId', '=', 'own.tenantId')
          .on((eb) => sql<boolean>`${eb.ref('n.path')} @> ${eb.ref('own.path')}`),
      )
      .innerJoin('OrgType as t', (join) =>
        join.onRef('t.tenantId', '=', 'n.tenantId').onRef('t.id', '=', 'n.orgTypeId'),
      )
      .select(['n.id', 'n.name', 't.name as kind'])
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .orderBy('n.depth')
      .execute(),
  )

export const makeGrantPlaces = ({ withDb }: GrantsDeps) => ({
  /**
   * The units the caller may give roles at, as they are read down a page, and
   * at which of them this one can be held. A role of the whole tenant is held
   * at none.
   */
  places: Effect.fn('Rbac.grants.places')(function* (
    tenantId: string,
    roleId: string,
    scope: GrantScope,
    locale: SupportedLocale,
  ) {
    return yield* withDb(
      Effect.gen(function* () {
        const role = yield* roleForGrant(tenantId, roleId)
        if (!role) return yield* new RoleNotFound()
        if (role.kind === 'tenant') return []
        return unitsAsRead(yield* unitsToGiveAt(tenantId, roleId, scope.manage), locale).map(
          ({ id, name, parentId, orgTypeName, fits }) => ({
            id,
            name,
            parentId,
            orgTypeName,
            fits,
          }),
        )
      }).pipe(Effect.catchTag('QueryFailed', Effect.die)),
    )
  }),

  /** where somebody stands, from the top down, for their own roles to be told along it */
  standing: (tenantId: string, userId: string) =>
    withDb(unitsDownTo(tenantId, userId).pipe(Effect.orDie)),

  /** the roles somebody holds in the organization, by which they may appoint others */
  heldBy: (tenantId: string, userId: string) =>
    withDb(heldRoleIds(tenantId, userId).pipe(Effect.orDie)),
})
