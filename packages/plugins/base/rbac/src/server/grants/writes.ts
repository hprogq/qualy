import { sql } from 'kysely'
import type { GrantTarget } from '@qualy/rbac-contract'
import { db, inForce } from '../db.ts'
import { GrantExists } from '../errors.ts'

// Giving a role, one statement each.

export const grantConstraints: Record<string, () => GrantExists> = {
  uq_role_grants_anchored: () => new GrantExists(),
  uq_role_grants_tenant_wide: () => new GrantExists(),
}

/**
 * Where a grant stands, as the authority questions take it. An anchored
 * grant always has a coverage (a check constraint on the table).
 */
export const targetOf = (grant: {
  orgNodeId: string | null
  coverage: 'self' | 'subtree' | null
}): GrantTarget =>
  grant.orgNodeId === null
    ? { kind: 'tenant' }
    : { kind: 'org-node', orgNodeId: grant.orgNodeId, coverage: grant.coverage! }

/**
 * Every grant one person holds in force, general or confined to one
 * resource, whatever the state of its role.
 *
 * A grant of a role disabled for now is kept (ruled 2026-09-25): it confers
 * nothing today, and all of it again the day the role is enabled - which
 * nobody re-asks about whoever changed the holder's account meanwhile. A
 * confined one is kept because it is authority inside its resource. A grant
 * revoked or past its term is not held.
 */
export const conferredOn = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .innerJoin('Role as r', (join) =>
        join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
      )
      .select((eb) => [
        'g.roleId',
        'g.orgNodeId',
        eb.ref('g.coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
      ])
      .where('g.tenantId', '=', tenantId)
      .where('g.userId', '=', userId)
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .execute(),
  )

export const insertGrant = (input: {
  tenantId: string
  userId: string
  roleId: string
  orgNodeId: string | null
  coverage: 'self' | 'subtree' | null
  resource: { namespace: string; type: string; id: string } | null
  validUntil: number | null
  createdBy: string
}) =>
  db.query((k) =>
    k
      .insertInto('RoleGrant')
      .values({
        tenantId: input.tenantId,
        userId: input.userId,
        roleId: input.roleId,
        orgNodeId: input.orgNodeId,
        coverage: input.coverage,
        resourceNamespace: input.resource?.namespace ?? null,
        resourceType: input.resource?.type ?? null,
        resourceId: input.resource?.id ?? null,
        validUntil:
          input.validUntil === null ? null : sql`to_timestamp(${input.validUntil} / 1000.0)`,
        createdBy: input.createdBy,
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow(),
  )

/**
 * Closes the lapsed grants that still hold the slot a new grant needs.
 *
 * The unique indexes exclude revoked rows but cannot exclude expired ones (an
 * index predicate cannot read the clock), so a grant past its window kept its
 * (user, role, anchor, resource) slot while every read already treated it as
 * gone: appointing the same person again after it ran out collided with
 * nothing anybody could see. Marking it revoked at the moment it lapsed
 * records what already happened, and frees the slot.
 */
export const closeLapsedGrants = (input: {
  tenantId: string
  userId: string
  roleId: string
  orgNodeId: string | null
  coverage: 'self' | 'subtree' | null
  resourceId: string | null
}) =>
  db.query((k) => {
    let lapsed = k
      .updateTable('RoleGrant')
      .set({ revokedAt: sql`valid_until` } as never)
      .where('tenantId', '=', input.tenantId)
      .where('userId', '=', input.userId)
      .where('roleId', '=', input.roleId)
      .where('revokedAt', 'is', null)
      .where('validUntil', '<=', sql<Date>`now()`)
    lapsed =
      input.orgNodeId === null
        ? lapsed.where('orgNodeId', 'is', null)
        : lapsed.where('orgNodeId', '=', input.orgNodeId).where('coverage', '=', input.coverage)
    lapsed =
      input.resourceId === null
        ? lapsed.where('resourceId', 'is', null)
        : lapsed.where('resourceId', '=', input.resourceId)
    return lapsed.execute()
  })
