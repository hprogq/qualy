import { Effect } from 'effect'
import { type Expression, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import {
  type AuthorizationScope,
  CANONICAL_ADMIN_ROLE,
  type OrgNodeRef,
  scopeCoverage,
  scopeCoverageAtLeast,
} from '@qualy/rbac-contract'
import { admitsOrgType, admitsUserType, appointmentHeld, db, inForce } from '../db.ts'

// Who holds which role, where, and until when, as it is read.

export interface GrantScope {
  read: AuthorizationScope
  manage: AuthorizationScope
  /** a tenant-wide grant has no node, so node coverage cannot decide it */
  tenantGrants: { read: boolean; manage: boolean }
  /**
   * Whether the caller holds the canonical administrator role, which alone
   * may give or take back that role; reaching its grant is not enough.
   */
  administrator: boolean
  /**
   * Who the caller is: their own grants they may shed without being able to
   * appoint them, and anybody else's only by holding the appointment.
   */
  userId: string
}

/**
 * Why a role cannot be given here, in words a screen can act on.
 *
 * `authority` is the caller's: the office is not theirs to fill. `closed` is
 * the office's own: nobody may be newly given it. Every other one is about
 * this person or this place, for an office that is - which is what lets a
 * form show those and leave the rest of the catalog out.
 */
export type RoleRefusal =
  | 'user-type'
  | 'org-type'
  | 'person-disabled'
  | 'authority'
  | 'closed'
  | 'self-escalation'
  | 'unavailable'

/**
 * Whether the caller administers grants of the asked reach at the asked
 * place, which does not depend on the role: `unit-only` is a caller who may
 * give authority over that unit alone and was asked about its whole subtree.
 */
export type GrantReach = 'within' | 'unit-only' | 'outside'

/**
 * Whether a grant is inside a scope, for a query that has outer-joined its node.
 *
 * Takes expressions rather than a builder, so it composes into both the filter
 * and the projection without either having to name the closure's table types.
 */
const withinScope = (
  refs: OrgNodeRef & { orgNodeId: Expression<string | null> },
  held: AuthorizationScope,
  /** a tenant-wide grant has no node, so node coverage cannot decide it */
  tenantWide: boolean,
  /**
   * The row's own coverage, when the answer is about administering it.
   *
   * Reaching a node and being allowed to change a grant standing there are
   * two questions: the write has always compared the caller's reach against
   * the grant's own, and a projection that only asked the first offered a
   * revoke press the write then answered 403 to. Absent for the visibility
   * filter, which really is only about reaching.
   */
  coverage?: Expression<string | null>,
) =>
  sql<boolean>`case when ${refs.orgNodeId} is null then ${tenantWide}
    else ${coverage === undefined ? scopeCoverage(held, refs) : scopeCoverageAtLeast(held, refs, coverage)} end`

/**
 * The grants a caller may see, with whether they may change each one.
 *
 * The visibility filter is pushed into the statement rather than applied row
 * by row afterwards, which is also what makes the keyset page correct: a page
 * assembled and then filtered returns short pages and a cursor that skips.
 */
export const grantRows = (
  tenantId: string,
  filter: {
    userId?: string
    orgNodeId?: string
    /** held at this unit or at any below it */
    under?: string
    roleId?: string
    /** part of a holder's name or number, or of the name of the unit it is held at */
    search?: string
    /** only grants of roles that confer anything now: a disabled role holds nothing */
    activeRoles?: true
  },
  scope: GrantScope | undefined,
  page: { after?: string; offset?: number; limit: number; count?: boolean } | undefined,
) =>
  db.query(async (k) => {
    let found = k
      .selectFrom('RoleGrant as g')
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'g.tenantId').onRef('u.id', '=', 'g.userId'),
      )
      .innerJoin('Role as r', (join) =>
        join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
      )
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'g.tenantId').onRef('n.id', '=', 'g.orgNodeId'),
      )
      .where('g.tenantId', '=', tenantId)
      // a withdrawn or expired grant is not authority, so it is not on the
      // screen that administers authority either
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .where((eb) =>
        scope === undefined
          ? sql<boolean>`true`
          : withinScope(
              {
                orgNodeId: eb.ref('g.orgNodeId'),
                id: eb.ref('n.id'),
                tenantId: eb.ref('n.tenantId'),
                path: eb.ref('n.path'),
              },
              scope.read,
              scope.tenantGrants.read,
            ),
      )
      .$if(filter.under !== undefined, (q) =>
        q.where(
          (eb) =>
            sql<boolean>`${eb.ref('n.path')} <@ (select qualy_over.path from org_nodes qualy_over
            where qualy_over.tenant_id = ${tenantId} and qualy_over.id = ${filter.under}::uuid)`,
        ),
      )
      .select((eb) => [
        'g.id',
        'g.userId',
        'u.displayName as userDisplayName',
        'u.businessNo as userBusinessNo',
        'g.createdAt',
        'g.roleId',
        'r.code as roleCode',
        'r.name as roleName',
        // the check constraint is what makes these two closed sets; the column
        // is a string as far as the schema's type is concerned
        eb.ref('r.kind').$castTo<'tenant' | 'org'>().as('roleKind'),
        // a grant of a disabled role confers nothing; a screen that lists it
        // beside live authority has to be able to say so
        eb.ref('r.status').$castTo<'draft' | 'active' | 'disabled'>().as('roleStatus'),
        'g.orgNodeId',
        'n.name as orgNodeName',
        eb.ref('g.coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
        // A grant confined to one object confers nothing outside it - every
        // general authorization question filters these rows out. Listed here
        // without saying so, they read as ordinary organizational authority
        // and carry the same revoke press, so the screen that administers
        // authority showed authority that is not what it looks like. The
        // object itself is named so that whoever owns that kind of object
        // can say what it is; the window is named because it is part of
        // what the grant IS, and the screen that shows one says when it ends.
        eb('g.resourceId', 'is not', null).$castTo<boolean>().as('scoped'),
        'g.resourceNamespace',
        'g.resourceType',
        'g.resourceId',
        'g.validFrom',
        'g.validUntil',
        (scope === undefined
          ? eb.lit(true)
          : eb.and([
              withinScope(
                {
                  orgNodeId: eb.ref('g.orgNodeId'),
                  id: eb.ref('n.id'),
                  tenantId: eb.ref('n.tenantId'),
                  path: eb.ref('n.path'),
                },
                scope.manage,
                scope.tenantGrants.manage,
                eb.ref('g.coverage'),
              ),
              // the revoke asks this too: the administrator role is only
              // given or taken back by somebody who holds it
              scope.administrator
                ? eb.lit(true)
                : eb('r.systemKey', 'is distinct from', CANONICAL_ADMIN_ROLE),
              // and somebody else's grant goes only with the authority that
              // would make it: the office is the caller's to appoint where
              // the grant stands. One's own is exempt, and the administrator
              // appoints without edges - the write's own two exceptions.
              scope.administrator
                ? eb.lit(true)
                : eb.or([
                    eb('g.userId', '=', scope.userId),
                    appointmentHeld({
                      tenantId: eb.ref('g.tenantId'),
                      actorUserId: scope.userId,
                      targetRoleId: eb.ref('g.roleId'),
                      orgNodeId: eb.ref('g.orgNodeId'),
                    }),
                  ]),
            ])
        )
          .$castTo<boolean>()
          .as('manageable'),
      ])

    // stated only when asked for, rather than `(? is null or ...)` wrapped
    // around each: an absent filter is now an absent clause
    if (filter.userId !== undefined) found = found.where('g.userId', '=', filter.userId)
    if (filter.orgNodeId !== undefined) found = found.where('g.orgNodeId', '=', filter.orgNodeId)
    if (filter.roleId !== undefined) found = found.where('g.roleId', '=', filter.roleId)
    if (filter.search !== undefined && filter.search !== '') {
      const like = likeContains(filter.search)
      found = found.where((eb) =>
        eb.or([
          eb('u.displayName', 'ilike', like),
          eb('u.businessNo', 'ilike', like),
          eb('n.name', 'ilike', like),
        ]),
      )
    }
    if (filter.activeRoles === true) found = found.where('r.status', '=', 'active')
    // how many match, for a list walked by page number: counted over exactly
    // the filter and the reach the rows themselves are read through
    const total =
      page?.count === true
        ? Number(
            (
              await found
                .clearSelect()
                .select((eb) => eb.fn.countAll<string>().as('count'))
                .executeTakeFirstOrThrow()
            ).count,
          )
        : null
    if (page?.after !== undefined) found = found.where('g.id', '>', page.after)
    // by holder for a page a person reads, by id for a cursor a program follows
    found =
      page?.offset === undefined
        ? found.orderBy('g.id')
        : found.orderBy('u.displayName').orderBy('g.id').offset(page.offset)
    if (page) found = found.limit(page.limit)
    return { rows: await found.execute(), total }
  })

export type GrantRow = Effect.Success<ReturnType<typeof grantRows>>['rows'][number]

/** as many holders of one office at one unit as are named; how many there are is said beside them */
const NAMED = 5

/**
 * The duties that reach one unit: the ones held right there, and the ones held
 * above it over everything under it. A few holders of each by name, those the
 * caller may read; a duty confined to one object is not a duty over the unit.
 */
export const dutiesOver = (tenantId: string, orgNodeId: string, scope: GrantScope) =>
  db.query((k) =>
    k
      .selectFrom((eb) =>
        eb
          .selectFrom('RoleGrant as g')
          .innerJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'g.tenantId').onRef('u.id', '=', 'g.userId'),
          )
          .innerJoin('Role as r', (join) =>
            join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
          )
          .innerJoin('OrgNode as n', (join) =>
            join.onRef('n.tenantId', '=', 'g.tenantId').onRef('n.id', '=', 'g.orgNodeId'),
          )
          .innerJoin('OrgNode as unit', (join) =>
            join.onRef('unit.tenantId', '=', 'g.tenantId').on('unit.id', '=', orgNodeId),
          )
          .where('g.tenantId', '=', tenantId)
          .where('g.resourceId', 'is', null)
          .where('r.status', '=', 'active')
          .where('unit.deletedAt', 'is', null)
          .where((where) =>
            inForce({
              revokedAt: where.ref('g.revokedAt'),
              validFrom: where.ref('g.validFrom'),
              validUntil: where.ref('g.validUntil'),
            }),
          )
          .where((where) =>
            where.or([
              where('n.id', '=', orgNodeId),
              where.and([
                where('g.coverage', '=', 'subtree'),
                sql<boolean>`${where.ref('n.path')} @> ${where.ref('unit.path')}`,
              ]),
            ]),
          )
          .where((where) =>
            scopeCoverage(scope.read, {
              id: where.ref('n.id'),
              tenantId: where.ref('n.tenantId'),
              path: where.ref('n.path'),
            }),
          )
          .select((row) => [
            // names of one lower-case word: what is named here is read again outside
            'g.roleId as role',
            'r.name as office',
            'n.id as at',
            'n.name as place',
            'n.depth as deep',
            'g.userId as holder',
            'u.displayName as called',
            row.fn
              .agg<string>('row_number')
              .over((over) =>
                over
                  .partitionBy(['g.orgNodeId', 'g.roleId'])
                  .orderBy('u.displayName')
                  .orderBy('g.id'),
              )
              .as('nth'),
            row.fn
              .countAll<string>()
              .over((over) => over.partitionBy(['g.orgNodeId', 'g.roleId']))
              .as('many'),
          ])
          .as('duty'),
      )
      .selectAll()
      .where('duty.nth', '<=', String(NAMED))
      .orderBy('duty.deep', 'desc')
      .orderBy('duty.office')
      .orderBy('duty.nth')
      .execute(),
  )

export const roleForGrant = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role')
      .select((eb) => [
        'id',
        'code',
        'systemKey',
        'assignable',
        eb.ref('kind').$castTo<'tenant' | 'org'>().as('kind'),
        eb.ref('permissionMode').$castTo<'explicit' | 'all-active'>().as('permissionMode'),
        eb.ref('status').$castTo<'draft' | 'active' | 'disabled'>().as('status'),
      ])
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .executeTakeFirst(),
  )

export const roleSystemKey = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role')
      .select('systemKey')
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .executeTakeFirst(),
  )

export const userForGrant = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('User')
      .select(['userTypeId', 'enabled'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', userId)
      // a deleted person is nobody to appoint, whatever their row still says
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/** the same of many; whoever is not there is not in the answer */
export const usersForGrants = (tenantId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed([] as { id: string; userTypeId: string | null; enabled: boolean }[])
    : db.query((k) =>
        k
          .selectFrom('User')
          .select(['id', 'userTypeId', 'enabled'])
          .where('tenantId', '=', tenantId)
          .where('id', '=', sql<string>`any(${[...userIds]}::uuid[])`)
          .where('deletedAt', 'is', null)
          .execute(),
      )

/**
 * The roles one person holds in the organization right now: through a grant
 * in force and not confined to one object. A confined grant is authority
 * inside its object and says nothing about which offices the holder has in
 * the organization.
 */
export const heldRoleIds = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('RoleGrant as g')
        .select('g.roleId')
        .distinct()
        .where('g.tenantId', '=', tenantId)
        .where('g.userId', '=', userId)
        .where('g.resourceId', 'is', null)
        .where((eb) =>
          inForce({
            revokedAt: eb.ref('g.revokedAt'),
            validFrom: eb.ref('g.validFrom'),
            validUntil: eb.ref('g.validUntil'),
          }),
        )
        .execute(),
    )
    .pipe(Effect.map((rows) => new Set(rows.map((row) => row.roleId))))

/**
 * Whether the role admits this kind of person, and this kind of node.
 *
 * Asked of the role row so the mode is part of the answer: a role that admits
 * everyone has no rows to find, and a lookup in the list alone would read that
 * as admitting nobody.
 */
export const roleAdmits = (
  tenantId: string,
  roleId: string,
  what: { userTypeId: string } | { orgTypeId: string },
) =>
  db
    .query((k) =>
      k
        .selectFrom('Role as r')
        .where('r.tenantId', '=', tenantId)
        .where('r.id', '=', roleId)
        .select((eb) => {
          const role = {
            tenantId: eb.ref('r.tenantId'),
            id: eb.ref('r.id'),
            eligibilityMode: eb.ref('r.eligibilityMode'),
            anchorMode: eb.ref('r.anchorMode'),
          }
          return (
            'userTypeId' in what
              ? admitsUserType(role, eb.val(what.userTypeId))
              : admitsOrgType(role, eb.val(what.orgTypeId))
          ).as('admitted')
        })
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.admitted === true))

/** the node type a grant would anchor on, which decides whether the role may */
export const orgNodeType = (tenantId: string, orgNodeId: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode')
      .select(['id', 'orgTypeId'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', orgNodeId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )

/**
 * What a question about giving at a place turns on: the kind of place, and
 * which of the actor's grants stand over it. Two places the same grants stand
 * over, to the same reach, have the same answer - and a grant reaching no
 * further than its own unit stands over that unit alone.
 */
export const placesForGrants = (
  tenantId: string,
  actorUserId: string,
  orgNodeIds: readonly string[],
) =>
  orgNodeIds.length === 0
    ? Effect.succeed([] as { id: string; orgTypeId: string; standing: string }[])
    : db.query((k) =>
        k
          .selectFrom('OrgNode as n')
          .select((eb) => [
            'n.id',
            'n.orgTypeId',
            sql<string>`(
              select coalesce(string_agg(g.id::text, ' ' order by g.id), '')
                from role_grants g
                join org_nodes a on a.tenant_id = g.tenant_id and a.id = g.org_node_id
               where g.tenant_id = ${eb.ref('n.tenantId')} and g.user_id = ${actorUserId}
                 and g.revoked_at is null
                 and (a.id = ${eb.ref('n.id')}
                   or (g.coverage = 'subtree' and a.path @> ${eb.ref('n.path')}))
            )`.as('standing'),
          ])
          .where('n.tenantId', '=', tenantId)
          .where('n.id', '=', sql<string>`any(${[...orgNodeIds]}::uuid[])`)
          .where('n.deletedAt', 'is', null)
          .execute(),
      )

/**
 * Whether the actor themselves holds the canonical administrator role.
 *
 * A general question about authority, so it is asked the way every other
 * general question is: a grant that has been withdrawn or has fallen outside
 * its validity window holds nothing, and a grant confined to one resource
 * confers nothing anywhere else. Without those two lines an ex-administrator
 * kept the two things this answer decides - the bypass of the appointment
 * graph, and the reservation on the administrator role itself.
 */
export const holdsCanonicalAdmin = (tenantId: string, userId: string, canonicalKey: string) =>
  db
    .query((k) =>
      k
        .selectFrom('RoleGrant as g')
        .innerJoin('Role as r', (join) =>
          join
            .onRef('r.tenantId', '=', 'g.tenantId')
            .onRef('r.id', '=', 'g.roleId')
            .on('r.systemKey', '=', canonicalKey)
            .on('r.status', '=', 'active'),
        )
        .innerJoin('User as u', (join) =>
          join
            .onRef('u.tenantId', '=', 'g.tenantId')
            .onRef('u.id', '=', 'g.userId')
            .on('u.enabled', '=', true),
        )
        .where('g.tenantId', '=', tenantId)
        .where('g.userId', '=', userId)
        .where((eb) =>
          inForce({
            revokedAt: eb.ref('g.revokedAt'),
            validFrom: eb.ref('g.validFrom'),
            validUntil: eb.ref('g.validUntil'),
          }),
        )
        .where('g.resourceId', 'is', null)
        .select('g.id')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * What a grant is called in the trail: who, and as what.
 *
 * A grant has no name of its own, and its id told a reader of the audit log
 * nothing - "withdrew 01a0b19f-..." had to be looked up to mean anything. The
 * two names are a snapshot: the trail says what they were when it happened.
 */
export const grantLabels = (
  tenantId: string,
  grants: readonly { readonly userId: string; readonly roleId: string }[],
) =>
  db
    .query(async (k) => {
      const people = await k
        .selectFrom('User')
        .select(['id', 'displayName'])
        .where('tenantId', '=', tenantId)
        .where(
          'id',
          '=',
          sql<string>`any(${[...new Set(grants.map((one) => one.userId))]}::uuid[])`,
        )
        .execute()
      const roles = await k
        .selectFrom('Role')
        .select(['id', 'name'])
        .where('tenantId', '=', tenantId)
        .where(
          'id',
          '=',
          sql<string>`any(${[...new Set(grants.map((one) => one.roleId))]}::uuid[])`,
        )
        .execute()
      return {
        people: new Map(people.map((one) => [one.id, one.displayName])),
        roles: new Map(roles.map((one) => [one.id, one.name])),
      }
    })
    .pipe(
      Effect.map(
        ({ people, roles }) =>
          ({ userId, roleId }: { readonly userId: string; readonly roleId: string }) =>
            `${people.get(userId) ?? userId} / ${roles.get(roleId) ?? roleId}`,
      ),
    )

export const oneGrant = (tenantId: string, grantId: string) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .select((eb) => [
        'g.userId',
        'g.roleId',
        'g.orgNodeId',
        eb.ref('g.coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
        'g.resourceNamespace',
        'g.resourceType',
        'g.resourceId',
      ])
      .where('g.tenantId', '=', tenantId)
      .where('g.id', '=', grantId)
      // a grant already withdrawn has nothing left to revoke
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .executeTakeFirst(),
  )

/** the people a role is to be given to: what they are called and where each of them stands */
export const peopleForGrants = (tenantId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('User')
      .select(['id', 'displayName', 'primaryOrgNodeId'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', sql<string>`any(${[...userIds]}::uuid[])`)
      .where('deletedAt', 'is', null)
      .execute(),
  )

/** who holds the role at a place already, as widely as is asked for, in force and for no one object */
export const standingGrants = (tenantId: string, roleId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .select((eb) => [
        'g.userId',
        'g.orgNodeId',
        eb.ref('g.coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
      ])
      .where('g.tenantId', '=', tenantId)
      .where('g.roleId', '=', roleId)
      .where('g.resourceId', 'is', null)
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

/** the units some grants are held at, by what they are called */
export const placeNames = (tenantId: string, orgNodeIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select(['id', 'name'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', sql<string>`any(${[...orgNodeIds]}::uuid[])`)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

export const setGrantTerm = (
  tenantId: string,
  grantIds: readonly string[],
  validUntil: Date | null,
) =>
  db.query((k) =>
    k
      .updateTable('RoleGrant')
      .set({ validUntil } as never)
      .where('tenantId', '=', tenantId)
      .where('id', '=', sql<string>`any(${[...grantIds]}::uuid[])`)
      .execute(),
  )

/**
 * Grants nobody has withdrawn yet, run out or not, and whether each has run
 * out.
 *
 * What the owner of an object closes: a grant past its term confers nothing,
 * but its record still names it, and marking it withdrawn is what lets the
 * record go. Run out means past `valid_until` and nothing else: a grant whose
 * term has not begun yet is not in force either, but it will be, so it is
 * not over.
 */
export const unrevokedGrants = (tenantId: string, grantIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .select((eb) => [
        'g.id',
        'g.userId',
        'g.roleId',
        'g.orgNodeId',
        eb.ref('g.coverage').$castTo<'self' | 'subtree' | null>().as('coverage'),
        'g.resourceNamespace',
        'g.resourceType',
        'g.resourceId',
        'g.validUntil',
        eb
          .and([eb('g.validUntil', 'is not', null), eb('g.validUntil', '<=', sql<Date>`now()`)])
          .$castTo<boolean>()
          .as('lapsed'),
      ])
      .where('g.tenantId', '=', tenantId)
      .where('g.id', '=', sql<string>`any(${[...grantIds]}::uuid[])`)
      .where('g.revokedAt', 'is', null)
      .execute(),
  )

export type UnrevokedGrant = Effect.Success<ReturnType<typeof unrevokedGrants>>[number]
