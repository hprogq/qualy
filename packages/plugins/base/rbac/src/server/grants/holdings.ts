import { Effect } from 'effect'
import { sql } from 'kysely'
import {
  type AuthorizationScope,
  canonicalTenantAdmin,
  type Principal,
  scopeCoverage,
} from '@qualy/rbac-contract'
import type { HoldingsAsked } from '@qualy/rbac-contract/effect'
import { admitsUserType, db, inForce } from '../db.ts'
import type { GrantsDeps } from './deps.ts'
import type { Withdrawing } from './withdrawing.ts'

// What people hold, asked of many at once: for a list of people that says
// their roles, and for a change of the people themselves.

/** a role and whoever holds it in the organization, once however many units it is held at */
const rolesHeld = (tenantId: string, read: AuthorizationScope) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .innerJoin('Role as r', (join) =>
        join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
      )
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'g.tenantId').onRef('n.id', '=', 'g.orgNodeId'),
      )
      .select(['g.userId', 'g.roleId', 'r.name as roleName'])
      .distinct()
      .where('g.tenantId', '=', tenantId)
      .where('g.resourceId', 'is', null)
      .where('r.status', '=', 'active')
      .where((eb) =>
        eb.or([
          eb('g.orgNodeId', 'is', null),
          scopeCoverage(read, {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          }),
        ]),
      )
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .execute(),
  )

const holdings = (tenantId: string, userIds: readonly string[], which: HoldingsAsked) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .innerJoin('Role as r', (join) =>
        join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
      )
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'g.tenantId').onRef('u.id', '=', 'g.userId'),
      )
      .select(['g.id as grantId', 'g.userId', 'g.roleId', 'g.orgNodeId', 'r.name as roleName'])
      .where('g.tenantId', '=', tenantId)
      .where('g.userId', '=', sql<string>`any(${[...userIds]}::uuid[])`)
      .where('g.resourceId', 'is', null)
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .$if(which.kind === 'own-unit', (q) => q.whereRef('g.orgNodeId', '=', 'u.primaryOrgNodeId'))
      .$if(which.kind === 'unfit', (q) =>
        q
          .where((eb) =>
            eb.not(
              admitsUserType(
                {
                  tenantId: eb.ref('g.tenantId'),
                  id: eb.ref('g.roleId'),
                  eligibilityMode: eb.ref('r.eligibilityMode'),
                  anchorMode: eb.ref('r.anchorMode'),
                },
                eb.val(which.kind === 'unfit' ? which.userTypeId : ''),
              ),
            ),
          )
          // whose authority does not come from who may hold the role
          .where((eb) =>
            eb.not(
              canonicalTenantAdmin({
                systemKey: eb.ref('r.systemKey'),
                kind: eb.ref('r.kind'),
                permissionMode: eb.ref('r.permissionMode'),
              }),
            ),
          ),
      )
      .orderBy('g.id')
      .execute(),
  )

/** what kind each of these people is, and whether they are in service */
const kindsOf = (tenantId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('User')
      .select(['id', 'userTypeId', 'enabled'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', sql<string>`any(${[...userIds]}::uuid[])`)
      .where('deletedAt', 'is', null)
      .execute(),
  )

export const makeHoldings = ({ withDb }: GrantsDeps, { withdraw }: Withdrawing) => ({
  heldRoles: (tenantId: string, read: AuthorizationScope) =>
    withDb(rolesHeld(tenantId, read).pipe(Effect.orDie)),

  kindsOf: (tenantId: string, userIds: readonly string[]) =>
    withDb(kindsOf(tenantId, userIds).pipe(Effect.orDie)),

  holdingsOf: (tenantId: string, userIds: readonly string[], which: HoldingsAsked) =>
    withDb(holdings(tenantId, userIds, which).pipe(Effect.orDie)),

  /** takes them back, on the caller's own transaction */
  takeBackHoldings: Effect.fn('Rbac.grants.takeBackHoldings')(function* (
    tenantId: string,
    actor: Principal,
    userIds: readonly string[],
    which: HoldingsAsked,
  ) {
    const found = yield* holdings(tenantId, userIds, which)
    if (found.length > 0) {
      yield* withdraw(
        tenantId,
        found.map(({ grantId, ...grant }) => ({ id: grantId, ...grant })),
        actor,
      )
    }
    return found.length
  }),
})
