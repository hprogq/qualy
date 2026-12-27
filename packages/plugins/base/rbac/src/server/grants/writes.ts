import { Effect } from 'effect'
import { sql } from 'kysely'
import type { GrantTarget } from '@qualy/rbac-contract'
import { db, inForce } from '../db.ts'
import { GrantExists } from '../errors.ts'

// Giving roles, one statement for as many as are given together.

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
 * Every grant these people hold in force, general or confined to one
 * resource, whatever the state of its role.
 *
 * A grant of a role disabled for now is kept (ruled 2026-09-25): it confers
 * nothing today, and all of it again the day the role is enabled - which
 * nobody re-asks about whoever changed the holder's account meanwhile. A
 * confined one is kept because it is authority inside its resource. A grant
 * revoked or past its term is not held.
 */
export const conferredOnAny = (tenantId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .innerJoin('Role as r', (join) =>
        join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
      )
      .select((eb) => [
        'g.userId',
        'g.roleId',
        'g.orgNodeId',
        eb.ref('g.coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
      ])
      .where('g.tenantId', '=', tenantId)
      .where('g.userId', '=', sql<string>`any(${[...userIds]}::uuid[])`)
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .execute(),
  )

/** a grant as it is written: somebody, a role, where, and until when */
export interface NewGrant {
  readonly userId: string
  readonly roleId: string
  readonly orgNodeId: string | null
  readonly coverage: 'self' | 'subtree' | null
  readonly validUntil: number | null
}

/** what makes one of the grants written together the one it is, within one object */
const slotOf = (grant: Omit<NewGrant, 'validUntil'>) =>
  [grant.userId, grant.roleId, grant.orgNodeId, grant.coverage].join(' ')

/** told as lists: many of them are more than a statement can name one parameter at a time */
const asTable = (grants: readonly NewGrant[]) => sql<{
  user_id: string
  role_id: string
  org_node_id: string | null
  coverage: string | null
  until: number | null
}>`(select * from unnest(
  ${grants.map(({ userId }) => userId)}::uuid[],
  ${grants.map(({ roleId }) => roleId)}::uuid[],
  ${grants.map(({ orgNodeId }) => orgNodeId)}::uuid[],
  ${grants.map(({ coverage }) => coverage)}::text[],
  ${grants.map(({ validUntil }) => validUntil)}::float8[]
) as given (user_id, role_id, org_node_id, coverage, until))`

/** writes them, and answers their ids in the order they came */
export const insertGrants = (input: {
  tenantId: string
  grants: readonly NewGrant[]
  resource: { namespace: string; type: string; id: string } | null
  createdBy: string
}) =>
  db
    .query((k) =>
      k
        .insertInto('RoleGrant')
        .columns([
          'tenantId',
          'userId',
          'roleId',
          'orgNodeId',
          'coverage',
          'validUntil',
          'resourceNamespace',
          'resourceType',
          'resourceId',
          'createdBy',
        ] as never)
        .expression(
          k
            .selectFrom(asTable(input.grants).as('given'))
            .select([
              sql`${input.tenantId}::uuid`.as('tenant'),
              'given.user_id',
              'given.role_id',
              'given.org_node_id',
              'given.coverage',
              sql`to_timestamp(given.until / 1000.0)`.as('until'),
              sql`${input.resource?.namespace ?? null}::text`.as('namespace'),
              sql`${input.resource?.type ?? null}::text`.as('type'),
              sql`${input.resource?.id ?? null}::uuid`.as('resource'),
              sql`${input.createdBy}::uuid`.as('by'),
            ]) as never,
        )
        .returning((eb) => [
          'id',
          'userId',
          'roleId',
          'orgNodeId',
          eb.ref('coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
        ])
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const ids = new Map(rows.map((row) => [slotOf(row), row.id]))
        return input.grants.map((grant) => ids.get(slotOf(grant))!)
      }),
    )

/**
 * Closes the lapsed grants that still hold the slots new grants need.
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
  grants: readonly NewGrant[]
  resourceId: string | null
}) =>
  db.query((k) =>
    k
      .updateTable('RoleGrant')
      .from(asTable(input.grants).as('given'))
      .set({ revokedAt: sql`valid_until` } as never)
      .where('RoleGrant.tenantId', '=', input.tenantId)
      .whereRef('RoleGrant.userId', '=', 'given.user_id')
      .whereRef('RoleGrant.roleId', '=', 'given.role_id')
      .whereRef('RoleGrant.orgNodeId', 'is not distinct from', 'given.org_node_id')
      .where(sql<boolean>`role_grants.coverage is not distinct from given.coverage`)
      .where('RoleGrant.resourceId', 'is not distinct from', input.resourceId)
      .where('RoleGrant.revokedAt', 'is', null)
      .where('RoleGrant.validUntil', '<=', sql<Date>`now()`)
      .execute(),
  )
