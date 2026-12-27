import { Effect } from 'effect'
import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import { expressionBuilder, sql, type Expression, type Kysely } from 'kysely'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities } from '../db/entities.ts'

// What rbac's queries may reach.
//
// Its own tables plus org's and auth's, because rbac declares database
// dependencies on both and its rows point at theirs: a grant names a user and
// a node. Nothing else - the assembly's manager knows every table in the
// deployment, and naming the closure here is what keeps a query from reaching
// a plugin rbac has no relationship with.

const closure = [...orgEntities, ...authEntities, ...entities] as const

export const db = Db.scope(closure)

/** the builder fragment helpers receive, inside a query's callback */
export type Db = ScopedKysely<typeof closure>

/** the tables the closure names, for a predicate that builds its own subquery */
export type Schema = Db extends Kysely<infer Tables> ? Tables : never

/** the same row org and auth lock, so the three cannot interleave */
export const lockTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('locked'))
      .where('id', '=', tenantId)
      .forUpdate()
      .execute(),
  )

export const userExists = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('id', '=', userId)
        // a deleted person cannot be granted anything: for authorization
        // they have left, whatever history still names them
        .where('deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** what a live person is called, for a screen that asks before giving them something */
export const userDisplayName = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .select('displayName')
        .where('tenantId', '=', tenantId)
        .where('id', '=', userId)
        .where('deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.displayName ?? null))

/**
 * Withdraws every live grant one person holds, in one statement.
 *
 * The rows stay - who could do what, and until when, is history - and the
 * revocation is attributed to whoever deleted the user. Returns how many
 * fell, which the audit event records.
 */
export const revokeAllGrantsOfUser = (tenantId: string, userId: string, actorId: string | null) =>
  db
    .query((k) =>
      k
        .updateTable('RoleGrant')
        .set({ revokedAt: sql`now()`, revokedBy: actorId } as never)
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .where('revokedAt', 'is', null)
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length))

export const orgNodeExists = (tenantId: string, orgNodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('id', '=', orgNodeId)
        // a unit that has left the structure anchors nothing new
        .where('deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether the node's row is there at all, in the bin or not.
 *
 * What the decision joins against: canAt answers for a binned unit (restoring
 * one is authorized there), so the explanation has to be able to as well.
 */
export const orgNodeRowExists = (tenantId: string, orgNodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('id', '=', orgNodeId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * One role or all of a tenant's, with the sets a role screen needs.
 *
 * Shared because the role screen and the grant picker both read it, and a
 * second projection would eventually disagree about what a role currently
 * carries.
 */
/**
 * The role columns the eligibility predicates read, wherever a query aliased
 * them.
 *
 * References rather than an alias string, for the same reason the scope
 * predicate takes them: a query that renamed its join stops compiling instead
 * of describing a table that is not there.
 */
export interface RoleEligibilityRef {
  readonly tenantId: Expression<string>
  readonly id: Expression<string>
  readonly eligibilityMode: Expression<string>
  // null on a tenant role, which has no anchor dimension; the comparison
  // against 'unrestricted' is null-safe, and no tenant grant carries a node
  // for the org-type test to ever run against
  readonly anchorMode: Expression<string | null>
}

/**
 * Whether a role admits this kind of person, and this kind of node.
 *
 * One definition each, because four questions are asked of them - may this
 * grant be created, would this edit strand a grant, would deleting this user
 * type leave a role nobody can hold, would retyping this person invalidate a
 * grant - and four hand-written copies of "is it in the list, unless the mode
 * says everything" is four chances to forget the mode.
 */
export const admitsUserType = (role: RoleEligibilityRef, userTypeId: Expression<string>) => {
  const eb = expressionBuilder<Schema>()
  return eb.or([
    eb(role.eligibilityMode, '=', 'unrestricted'),
    eb.exists(
      eb
        .selectFrom('RoleAllowedUserType as t')
        .select('t.roleId')
        .where('t.tenantId', '=', role.tenantId)
        .where('t.roleId', '=', role.id)
        .where('t.userTypeId', '=', userTypeId),
    ),
  ])
}

/**
 * Nullable, because the node is outer-joined wherever a tenant grant may be in
 * the same result set. Such a row has no node for this to decide, and the
 * caller says so with a null test rather than by handing over a node that is
 * not there.
 */
export const admitsOrgType = (role: RoleEligibilityRef, orgTypeId: Expression<string | null>) => {
  const eb = expressionBuilder<Schema>()
  return eb.or([
    eb(role.anchorMode, '=', 'unrestricted'),
    eb.exists(
      eb
        .selectFrom('RoleAllowedOrgType as t')
        .select('t.roleId')
        .where('t.tenantId', '=', role.tenantId)
        .where('t.roleId', '=', role.id)
        .where('t.orgTypeId', '=', orgTypeId),
    ),
  ])
}

/** the grant columns that say whether it still stands, wherever a query aliased them */
export interface GrantValidityRef {
  readonly revokedAt: Expression<Date | null>
  readonly validFrom: Expression<Date | null>
  readonly validUntil: Expression<Date | null>
}

/**
 * A grant that is in force right now.
 *
 * One definition, because "withdrawn" has to mean the same thing to the
 * decision and to everything that administers or displays it. It did not: the
 * deciding statements honoured `revoked_at`, the administration queries did
 * not, and a grant withdrawn when a batch unstaffed somebody went on refusing
 * that person's user-type change, blocking their role's deletion and showing
 * on the grants screen as authority they no longer had. The partial unique
 * indexes on role_grants say the same thing about a revoked row: it is inert.
 */
export const inForce = (grant: GrantValidityRef) => sql<boolean>`(
  ${grant.revokedAt} is null
  and (${grant.validFrom} is null or ${grant.validFrom} <= now())
  and (${grant.validUntil} is null or ${grant.validUntil} > now())
)`

/** an aggregate over no rows is null; the projections promise a list */
const emptyArray = sql<string[]>`'{}'::text[]`

/** the user types or node types a role's allow-list names, as text ids */
export const allowedTypeIds = (
  kind: 'user' | 'org',
  role: {
    readonly tenantId: Expression<string> | string
    readonly id: Expression<string> | string
  },
) => {
  const eb = expressionBuilder<Schema>()
  const ids =
    kind === 'user'
      ? eb
          .selectFrom('RoleAllowedUserType as t')
          .select((agg) =>
            agg.fn.agg<string[]>('array_agg', [agg.cast('t.userTypeId', 'text')]).as('ids'),
          )
          .where('t.tenantId', '=', role.tenantId)
          .where('t.roleId', '=', role.id)
      : eb
          .selectFrom('RoleAllowedOrgType as t')
          .select((agg) =>
            agg.fn.agg<string[]>('array_agg', [agg.cast('t.orgTypeId', 'text')]).as('ids'),
          )
          .where('t.tenantId', '=', role.tenantId)
          .where('t.roleId', '=', role.id)
  return eb.fn.coalesce(ids, emptyArray)
}

const roleProjection = (k: Db, tenantId: string) =>
  k
    .selectFrom('Role as r')
    .select((eb) => [
      'r.id',
      'r.code',
      'r.name',
      'r.description',
      'r.systemKey',
      'r.assignable',
      'r.version',
      eb.ref('r.kind').$castTo<'tenant' | 'org'>().as('kind'),
      eb.ref('r.status').$castTo<'draft' | 'active' | 'disabled'>().as('status'),
      eb.ref('r.permissionMode').$castTo<'explicit' | 'all-active'>().as('permissionMode'),
      // coalesced because a scalar subquery is nullable to the type system,
      // where count(*) is not: the projection promises a number
      eb.fn
        .coalesce(
          eb
            .selectFrom('RoleGrant as g')
            .select((count) => count.cast<number>(count.fn.countAll(), 'integer').as('count'))
            .whereRef('g.tenantId', '=', 'r.tenantId')
            .whereRef('g.roleId', '=', 'r.id')
            .where((grant) =>
              inForce({
                revokedAt: grant.ref('g.revokedAt'),
                validFrom: grant.ref('g.validFrom'),
                validUntil: grant.ref('g.validUntil'),
              }),
            ),
          eb.lit(0),
        )
        .as('grantCount'),
      // Any grant at all, withdrawn or lapsed included. A role anybody was
      // ever granted is only disabled, never deleted, so the grants that
      // record it keep its name; the delete guard reads this same column, so
      // the press a screen offers and the write cannot disagree.
      eb
        .exists(
          eb
            .selectFrom('RoleGrant as history')
            .select('history.id')
            .whereRef('history.tenantId', '=', 'r.tenantId')
            .whereRef('history.roleId', '=', 'r.id'),
        )
        .$castTo<boolean>()
        .as('everGranted'),
      eb.fn
        .coalesce(
          eb
            .selectFrom('RolePermission as rp')
            .innerJoin('Permission as p', 'p.id', 'rp.permissionId')
            .select((agg) =>
              agg.fn.agg<string[]>('array_agg', ['p.code']).orderBy('p.code').as('codes'),
            )
            .whereRef('rp.tenantId', '=', 'r.tenantId')
            .whereRef('rp.roleId', '=', 'r.id'),
          emptyArray,
        )
        .as('permissions'),
      eb.ref('r.eligibilityMode').$castTo<'unrestricted' | 'allow-list'>().as('eligibilityMode'),
      eb.ref('r.anchorMode').$castTo<'unrestricted' | 'allow-list'>().as('anchorMode'),
      allowedTypeIds('user', { tenantId: eb.ref('r.tenantId'), id: eb.ref('r.id') }).as(
        'allowedUserTypes',
      ),
      allowedTypeIds('org', { tenantId: eb.ref('r.tenantId'), id: eb.ref('r.id') }).as(
        'allowedOrgTypes',
      ),
    ])
    .where('r.tenantId', '=', tenantId)
    .orderBy('r.kind')
    .orderBy('r.code')

export const rolesOfTenant = (tenantId: string) =>
  db.query((k) => roleProjection(k, tenantId).execute())

export const oneRoleProjected = (tenantId: string, roleId: string) =>
  db.query((k) => roleProjection(k, tenantId).where('r.id', '=', roleId).executeTakeFirst())

/** what the projection returns, read off the query rather than restated */
export type RoleRow = Effect.Success<ReturnType<typeof rolesOfTenant>>[number]

/** the codes a role currently carries */
export const rolePermissionCodes = (tenantId: string, roleId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('RolePermission as rp')
        .innerJoin('Permission as p', 'p.id', 'rp.permissionId')
        .where('rp.tenantId', '=', tenantId)
        .where('rp.roleId', '=', roleId)
        .select('p.code')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.code)))

/**
 * Authority over one object.
 *
 * Written here rather than through the ordinary grant path because it answers
 * a different question: not "what does this person do in the organization" but
 * "what may they do to this one thing". The scope is set once - changing it
 * means revoking and granting again - so nothing a consumer has accepted can
 * widen underneath it.
 */
/** withdrawn, not deleted: an authority that once existed is a fact */
/**
 * Whether the actor holds a role whose appointment rules name this one, with
 * that holding in force where the grant anchors - as one predicate.
 *
 * The rule is read against the actor's live, general grants: revoked or
 * expired holdings appoint nobody, and authority confined to one resource
 * appoints nobody outside it. The holding also has to stand over the target
 * node - a college administrator's edge to "counsellor" is an edge for their
 * own college's subtree, not a licence to appoint counsellors anywhere. A
 * tenant-wide holding (no anchor) stands everywhere; a tenant-wide grant (no
 * node) is stood over by nothing else. Asked row by row, a grant's own null
 * node compares as unknown against every anchored holding, which the
 * predicate reads the same way.
 *
 * `across: 'subtree'` asks the wider question: whether the holding stands
 * over every node below the anchor as well, which a self holding at the
 * anchor does not. Appointing somebody at a node only needs the anchor; a
 * self-grant that would carry the edge across a subtree needs the subtree.
 *
 * A predicate rather than a query, so it is asked the same way wherever it
 * is asked: of one prospective grant by the write, and row by row by the
 * grants screen, which offers a revoke press by whether the caller could
 * have made the grant. It builds its own subquery, so a caller hands over
 * expressions for its row rather than naming its tables; the inner aliases
 * are spelled out because the row asked about is usually a `role_grants` row
 * aliased `g`, which a short alias here would shadow.
 */
export const appointmentHeld = (input: {
  tenantId: Expression<string> | string
  actorUserId: string
  targetRoleId: Expression<string> | string
  /** where the grant anchors; null for a tenant-wide one */
  orgNodeId: Expression<string | null> | string | null
  /** how far past the anchor the holding has to stand; the anchor alone by default */
  across?: 'self' | 'subtree'
}) => {
  const eb = expressionBuilder<Schema>()
  const node =
    typeof input.orgNodeId === 'string' ? eb.val<string | null>(input.orgNodeId) : input.orgNodeId
  return eb.exists(
    eb
      .selectFrom('RoleGrantRule as appointment_rule')
      .innerJoin('RoleGrant as appointer_grant', (join) =>
        join
          .onRef('appointer_grant.tenantId', '=', 'appointment_rule.tenantId')
          .onRef('appointer_grant.roleId', '=', 'appointment_rule.granterRoleId'),
      )
      .innerJoin('Role as appointer_role', (join) =>
        join
          .onRef('appointer_role.tenantId', '=', 'appointer_grant.tenantId')
          .onRef('appointer_role.id', '=', 'appointer_grant.roleId')
          .on('appointer_role.status', '=', 'active'),
      )
      .leftJoin('OrgNode as appointer_node', (join) =>
        join
          .onRef('appointer_node.tenantId', '=', 'appointer_grant.tenantId')
          .onRef('appointer_node.id', '=', 'appointer_grant.orgNodeId'),
      )
      .select('appointer_grant.id')
      .where('appointment_rule.tenantId', '=', input.tenantId)
      .where('appointment_rule.targetRoleId', '=', input.targetRoleId)
      .where('appointer_grant.userId', '=', input.actorUserId)
      .where('appointer_grant.resourceId', 'is', null)
      .where((held) =>
        inForce({
          revokedAt: held.ref('appointer_grant.revokedAt'),
          validFrom: held.ref('appointer_grant.validFrom'),
          validUntil: held.ref('appointer_grant.validUntil'),
        }),
      )
      .where((held) => {
        const everywhere = held('appointer_grant.orgNodeId', 'is', null)
        if (node === null) return everywhere
        const anchorPath = held
          .selectFrom('OrgNode as appointment_target')
          .select('appointment_target.path')
          .whereRef('appointment_target.tenantId', '=', 'appointer_grant.tenantId')
          .where((target) => target(node, '=', target.ref('appointment_target.id')))
        return held.or([
          everywhere,
          ...(input.across === 'subtree'
            ? []
            : [
                held.and([
                  held('appointer_grant.coverage', '=', 'self'),
                  held('appointer_grant.orgNodeId', '=', node),
                ]),
              ]),
          held.and([
            held('appointer_grant.coverage', '=', 'subtree'),
            held(anchorPath, '<@', held.ref('appointer_node.path')),
          ]),
        ])
      }),
  )
}

/** the same question, asked of one prospective grant */
export const ruleAllowsAppointment = (input: {
  tenantId: string
  actorUserId: string
  targetRoleId: string
  /** where the new grant anchors; null for a tenant-wide grant */
  orgNodeId: string | null
  /** how far past the anchor the holding has to stand; the anchor alone by default */
  across?: 'self' | 'subtree'
}) =>
  db
    .query((k) => k.selectNoFrom(appointmentHeld(input).as('allowed')).executeTakeFirst())
    .pipe(Effect.map((row) => row?.allowed === true))

/**
 * The offices a role appoints, named.
 *
 * The code travels with the id because these edges are read for three
 * different answers - what the editor shows, what a save already had, and
 * which appointment authority a self-grant would add - and the last one has to
 * say which office in words.
 */
export const grantRuleTargets = (tenantId: string, granterRoleId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('RoleGrantRule as rule')
        .innerJoin('Role as r', (join) =>
          join.onRef('r.tenantId', '=', 'rule.tenantId').onRef('r.id', '=', 'rule.targetRoleId'),
        )
        .select(['r.id', 'r.code', 'r.name'])
        .where('rule.tenantId', '=', tenantId)
        .where('rule.granterRoleId', '=', granterRoleId)
        .orderBy('r.code')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => ({ id: row.id, code: row.code, name: row.name }))))

/** every appointment edge of the tenant */
export const grantRulesOfTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrantRule')
      .select(['granterRoleId', 'targetRoleId'])
      .where('tenantId', '=', tenantId)
      .execute(),
  )

/**
 * How many people hold each role now, by the kind of person they are and by
 * the kind of unit they hold it at: what the rules of a role are changed in
 * view of. Authority confined to one object counts as well, since a rule may
 * not strand that either.
 */
export const holdersByKind = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('RoleGrant as g')
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'g.tenantId').onRef('u.id', '=', 'g.userId'),
      )
      .leftJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'g.tenantId').onRef('n.id', '=', 'g.orgNodeId'),
      )
      .where('g.tenantId', '=', tenantId)
      .where((eb) =>
        inForce({
          revokedAt: eb.ref('g.revokedAt'),
          validFrom: eb.ref('g.validFrom'),
          validUntil: eb.ref('g.validUntil'),
        }),
      )
      .select((eb) => [
        'g.roleId',
        eb.ref('u.userTypeId').$castTo<string>().as('userTypeId'),
        'n.orgTypeId',
        eb.fn.agg<string[]>('array_agg', [sql`distinct g.user_id::text`]).as('people'),
      ])
      .groupBy(['g.roleId', 'u.userTypeId', 'n.orgTypeId'])
      .execute(),
  )

/** the offices that appoint this one, for the editor and the impact dialog */
export const grantRuleSources = (tenantId: string, targetRoleId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('RoleGrantRule as rule')
        .innerJoin('Role as r', (join) =>
          join.onRef('r.tenantId', '=', 'rule.tenantId').onRef('r.id', '=', 'rule.granterRoleId'),
        )
        .select(['r.id', 'r.name'])
        .where('rule.tenantId', '=', tenantId)
        .where('rule.targetRoleId', '=', targetRoleId)
        .orderBy('r.name')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => ({ id: row.id, name: row.name }))))

/**
 * Whether the appointment graph, as it stands, lets this role reach itself.
 *
 * The DAG invariant, checked after the write inside the same tenant-locked
 * transaction: role mutations are serialized on that lock, so two edits
 * cannot each look acyclic and land a cycle together. Any new cycle must
 * pass through the role whose edges were just replaced, so walking out from
 * that one role is the whole question.
 */
export const appointmentCycleExists = (tenantId: string, roleId: string) =>
  db
    .query((k) =>
      k
        .withRecursive('walk(roleId)', (q) =>
          q
            .selectFrom('RoleGrantRule as rule')
            .select('rule.targetRoleId as roleId')
            .where('rule.tenantId', '=', tenantId)
            .where('rule.granterRoleId', '=', roleId)
            .union(
              q
                .selectFrom('RoleGrantRule as rule')
                .innerJoin('walk', 'walk.roleId', 'rule.granterRoleId')
                .select('rule.targetRoleId as roleId')
                .where('rule.tenantId', '=', tenantId),
            ),
        )
        .selectNoFrom((eb) =>
          eb
            .exists(eb.selectFrom('walk').select('walk.roleId').where('walk.roleId', '=', roleId))
            .as('cycled'),
        )
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Boolean(row.cycled)))

/** what appointment validation needs to know about each named target */
/** an office an appointment edge may point at, with the authority it carries */
export interface AppointmentTarget {
  readonly id: string
  readonly name: string
  readonly kind: 'tenant' | 'org'
  readonly codes: string[]
  /**
   * Whether it carries every active capability instead of a list of them.
   *
   * The canonical tenant administrator holds its authority by mode rather
   * than by rows, so reading `role_permissions` alone reports it as carrying
   * nothing at all - and an office measured as empty is an office anybody
   * may declare themselves an appointer of.
   */
  readonly allActive: boolean
}

export const rolesForAppointment = (tenantId: string, roleIds: readonly string[]) =>
  roleIds.length === 0
    ? Effect.succeed([] as readonly AppointmentTarget[])
    : db
        .query((k) =>
          k
            .selectFrom('Role as r')
            .leftJoin('RolePermission as rp', (join) =>
              join.onRef('rp.tenantId', '=', 'r.tenantId').onRef('rp.roleId', '=', 'r.id'),
            )
            .leftJoin('Permission as p', (join) => join.onRef('p.id', '=', 'rp.permissionId'))
            .select(['r.id', 'r.name', 'r.kind', 'r.permissionMode', 'p.code'])
            .where('r.tenantId', '=', tenantId)
            .where('r.id', 'in', [...roleIds])
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const byId = new Map<
              string,
              { -readonly [K in keyof AppointmentTarget]: AppointmentTarget[K] }
            >()
            for (const row of rows) {
              const held = byId.get(row.id) ?? {
                id: row.id,
                name: row.name,
                kind: row.kind as 'tenant' | 'org',
                codes: [],
                allActive: row.permissionMode === 'all-active',
              }
              if (row.code !== null) held.codes.push(row.code)
              byId.set(row.id, held)
            }
            return [...byId.values()] as readonly AppointmentTarget[]
          }),
        )

/** the appointment edges, replaced whole like every other role set */
export const replaceGrantRuleTargets = (
  tenantId: string,
  granterRoleId: string,
  targetRoleIds: readonly string[],
) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      targetRoleIds.length === 0
        ? k
            .deleteFrom('RoleGrantRule')
            .where('tenantId', '=', tenantId)
            .where('granterRoleId', '=', granterRoleId)
            .execute()
        : k
            .deleteFrom('RoleGrantRule')
            .where('tenantId', '=', tenantId)
            .where('granterRoleId', '=', granterRoleId)
            .where('targetRoleId', 'not in', [...targetRoleIds])
            .execute(),
    )
    for (const targetRoleId of new Set(targetRoleIds)) {
      yield* db.query((k) =>
        k
          .insertInto('RoleGrantRule')
          .values({ tenantId, granterRoleId, targetRoleId } as never)
          .onConflict((oc) => oc.doNothing())
          .execute(),
      )
    }
  })

export const revokeGrants = (
  tenantId: string,
  grantIds: readonly string[],
  actorId: string | null,
) =>
  db.query((k) =>
    k
      .updateTable('RoleGrant')
      .set({ revokedAt: sql`now()`, revokedBy: actorId } as never)
      .where('tenantId', '=', tenantId)
      .where('id', '=', sql<string>`any(${[...grantIds]}::uuid[])`)
      .where('revokedAt', 'is', null)
      .execute(),
  )

export const rolePermissionMode = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role')
      .select((eb) => eb.ref('permissionMode').$castTo<'explicit' | 'all-active'>().as('mode'))
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .executeTakeFirst(),
  )
