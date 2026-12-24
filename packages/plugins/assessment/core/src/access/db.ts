import { Effect } from 'effect'
import { type Expression, expressionBuilder, sql } from 'kysely'
import { db, epoch, msOrNull, type Schema } from '../db/sql.ts'

// Who may work on a round, and what that rests on.

export interface AccessSourceRow {
  id: string
  roleAssignmentId: string
  subjectId: string
  origin: 'inherited' | 'explicit'
  acceptedAt: number
  /** the ceiling: what this batch said yes to, whatever the role carries now */
  accepted: readonly string[]
  /**
   * The assignment as its own record has it, whether or not it still
   * stands: the role and unit a lapsed source came from are what a reader
   * needs to recognise it. Null only where that record is gone. The unit is
   * named at the reader's edge, which knows what they manage.
   */
  roleId: string | null
  roleName: string | null
  orgNodeId: string | null
  coverage: 'self' | 'subtree' | null
  /** withdrawn by the organization */
  revoked: boolean
  /** its validity ran out */
  expired: boolean
}

/**
 * Everybody this batch has accepted authority for who still exists.
 *
 * A deleted person's authority fell with them; the access page lists people
 * who can still act. The whole staff of one round, not a page of it: which
 * of them a filter keeps depends on what their assignments carry today,
 * which is rbac's answer rather than a column here.
 */
export const liveStaffIds = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessSource as s')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 's.tenantId').onRef('u.id', '=', 's.subjectId'),
        )
        .select('s.subjectId as userId')
        .distinct()
        .where('s.tenantId', '=', tenantId)
        .where('s.batchId', '=', batchId)
        .where('u.deletedAt', 'is', null)
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.userId)))

/** what this batch has accepted, with the ceiling each source carries */

export const accessSources = (tenantId: string, batchId: string, subjectIds?: readonly string[]) =>
  // a page with nobody on it asks about nobody, and `in ()` is not SQL
  subjectIds !== undefined && subjectIds.length === 0
    ? Effect.succeed<AccessSourceRow[]>([])
    : accessSourcesOf(tenantId, batchId, subjectIds)

const accessSourcesOf = (tenantId: string, batchId: string, subjectIds?: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessSource as s')
        // the assignment's own record, standing or not: a revoked one is kept
        // (rbac withdraws rather than deletes) and so is the role it named
        // (a role with grant history cannot be deleted)
        .leftJoin('RoleGrant as rg', (join) =>
          join.onRef('rg.tenantId', '=', 's.tenantId').onRef('rg.id', '=', 's.roleAssignmentId'),
        )
        .leftJoin('Role as r', (join) =>
          join.onRef('r.tenantId', '=', 'rg.tenantId').onRef('r.id', '=', 'rg.roleId'),
        )
        .select(['s.id', 's.roleAssignmentId', 's.subjectId', 's.origin'])
        .select([
          'rg.roleId as roleId',
          'r.name as roleName',
          'rg.orgNodeId as orgNodeId',
          'rg.coverage as coverage',
        ])
        .select((eb) => [
          epoch('s.accepted_at').as('acceptedAt'),
          eb.fn
            .coalesce(
              eb
                .selectFrom('BatchAccessSourcePermission as sp')
                .select((agg) =>
                  agg.fn
                    .agg<string[]>('array_agg', ['sp.permissionCode'])
                    .orderBy('sp.permissionCode')
                    .as('codes'),
                )
                .whereRef('sp.tenantId', '=', 's.tenantId')
                .whereRef('sp.sourceId', '=', 's.id'),
              sql<string[]>`'{}'::text[]`,
            )
            .as('accepted'),
          eb('rg.revokedAt', 'is not', null).$castTo<boolean>().as('revoked'),
          eb.fn
            .coalesce(eb('rg.validUntil', '<=', sql<Date>`now()`), eb.lit(false))
            .$castTo<boolean>()
            .as('expired'),
        ])
        .where('s.tenantId', '=', tenantId)
        .where('s.batchId', '=', batchId)
        .$if(subjectIds !== undefined, (query) =>
          query.where('s.subjectId', 'in', (subjectIds ?? []) as string[]),
        )
        .orderBy('s.acceptedAt')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        (rows as unknown as Record<string, unknown>[]).map(
          (row) => ({ ...row, acceptedAt: msOrNull(row.acceptedAt) }) as unknown as AccessSourceRow,
        ),
      ),
    )

/** accepting an assignment into this batch, with the ceiling it comes in at */
export const acceptAccessSource = (input: {
  tenantId: string
  batchId: string
  roleAssignmentId: string
  subjectId: string
  origin: 'inherited' | 'explicit'
  permissions: readonly string[]
  acceptedBy: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('BatchAccessSource')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          roleAssignmentId: input.roleAssignmentId,
          subjectId: input.subjectId,
          origin: input.origin,
          acceptedBy: input.acceptedBy,
        } as never)
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.flatMap((row) =>
        acceptPermissions(input.tenantId, row.id, input.permissions).pipe(Effect.as(row.id)),
      ),
    )

/** raising a source's ceiling, which is the only thing a synchronisation does */
export const acceptPermissions = (
  tenantId: string,
  sourceId: string,
  permissions: readonly string[],
) =>
  permissions.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchAccessSourcePermission')
            .values(
              permissions.map((permissionCode) => ({
                tenantId,
                sourceId,
                permissionCode,
              })) as never,
            )
            .onConflict((conflict) => conflict.doNothing())
            .execute(),
        )
        .pipe(Effect.asVoid)

/** what the batch has taken back, per person */
export const accessDenies = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessDeny')
        .select(['subjectId', 'permissionCode'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((rows) => rows as unknown as { subjectId: string; permissionCode: string }[]))

export const setAccessDeny = (input: {
  tenantId: string
  batchId: string
  subjectId: string
  permissionCode: string
  denied: boolean
  actorId: string | null
  reason: string | null
}) =>
  input.denied
    ? db.query((k) =>
        k
          .insertInto('BatchAccessDeny')
          .values({
            tenantId: input.tenantId,
            batchId: input.batchId,
            subjectId: input.subjectId,
            permissionCode: input.permissionCode,
            createdBy: input.actorId,
            reason: input.reason,
          } as never)
          .onConflict((conflict) => conflict.doNothing())
          .execute(),
      )
    : db.query((k) =>
        k
          .deleteFrom('BatchAccessDeny')
          .where('tenantId', '=', input.tenantId)
          .where('batchId', '=', input.batchId)
          .where('subjectId', '=', input.subjectId)
          .where('permissionCode', '=', input.permissionCode)
          .execute(),
      )

export const oneAccessSource = (tenantId: string, batchId: string, sourceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessSource')
        .select(['id', 'subjectId', 'roleAssignmentId', 'origin'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('id', '=', sourceId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map(
        (row) =>
          (row ?? null) as {
            id: string
            subjectId: string
            roleAssignmentId: string
            origin: 'inherited' | 'explicit'
          } | null,
      ),
    )

/** a draft's acceptances, cleared before they are drawn again */
export const clearAccessSources = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessSource')
      .where('tenantId', '=', tenantId)
      .where('batchId', '=', batchId)
      .execute(),
  )

/**
 * Letting go of what the organization has taken back.
 *
 * The ceiling records what this batch agreed to take from an assignment. Once
 * the organization stops carrying a capability the agreement is about nothing,
 * and keeping it would mean a later re-grant flows in unasked - the batch said
 * yes to something that has since been withdrawn, not to whatever comes back.
 */
export const dropAcceptedPermissions = (
  tenantId: string,
  sourceId: string,
  permissions: readonly string[],
) =>
  permissions.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .deleteFrom('BatchAccessSourcePermission')
            .where('tenantId', '=', tenantId)
            .where('sourceId', '=', sourceId)
            .where('permissionCode', 'in', permissions as string[])
            .execute(),
        )
        .pipe(Effect.asVoid)

/**
 * The assignments this batch made itself.
 *
 * They exist only for this batch, and the batch's record of them is their
 * one way out: the general revocation refuses a grant bound to a resource.
 * So whatever lets go of such a record - removing the batch, or clearing a
 * ceiling that emptied - revokes the assignment in the same transaction.
 * `emptied` narrows to the records nothing is left accepted on.
 */
export const explicitAssignments = (tenantId: string, batchId: string, which: 'all' | 'emptied') =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessSource as s')
        .select('s.roleAssignmentId')
        .where('s.tenantId', '=', tenantId)
        .where('s.batchId', '=', batchId)
        .where('s.origin', '=', 'explicit')
        .$if(which === 'emptied', (query) =>
          query.where((eb) =>
            eb.not(
              eb.exists(
                eb
                  .selectFrom('BatchAccessSourcePermission as p')
                  .select('p.sourceId')
                  .whereRef('p.tenantId', '=', 's.tenantId')
                  .whereRef('p.sourceId', '=', 's.id'),
              ),
            ),
          ),
        )
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.roleAssignmentId)))

/** a source that carries nothing is not a record of anything */
export const dropEmptyAccessSources = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .deleteFrom('BatchAccessSource')
        .where('BatchAccessSource.tenantId', '=', tenantId)
        .where('BatchAccessSource.batchId', '=', batchId)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('BatchAccessSourcePermission as p')
                .select('p.id')
                .whereRef('p.tenantId', '=', 'BatchAccessSource.tenantId')
                .whereRef('p.sourceId', '=', 'BatchAccessSource.id'),
            ),
          ),
        )
        .execute(),
    )
    .pipe(Effect.asVoid)

/**
 * This batch's records of its own appointments of one person, in one role at
 * one unit, whose assignment has since run out or been withdrawn - what a
 * new appointment to the same place replaces. The new one is kept.
 */
export const dropLapsedExplicitSources = (input: {
  tenantId: string
  batchId: string
  subjectId: string
  roleId: string
  orgNodeId: string
  keep: string
}) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessSource')
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where('subjectId', '=', input.subjectId)
      .where('origin', '=', 'explicit')
      .where('roleAssignmentId', '!=', input.keep)
      .where('roleAssignmentId', 'in', (qb) =>
        qb
          .selectFrom('RoleGrant as rg')
          .select('rg.id')
          .where('rg.tenantId', '=', input.tenantId)
          .where('rg.userId', '=', input.subjectId)
          .where('rg.roleId', '=', input.roleId)
          .where('rg.orgNodeId', '=', input.orgNodeId)
          .where('rg.resourceId', '=', input.batchId)
          .where((eb) =>
            eb.or([
              eb('rg.revokedAt', 'is not', null),
              eb('rg.validUntil', '<=', sql<Date>`now()`),
            ]),
          ),
      )
      .execute(),
  )

export const dropAccessSource = (tenantId: string, sourceId: string) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessSource')
      .where('tenantId', '=', tenantId)
      .where('id', '=', sourceId)
      .execute(),
  )

/** the display names the access page needs; the closure already reaches users */
export const namesOf = (tenantId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed([] as { id: string; displayName: string; businessNo: string | null }[])
    : db
        .query((k) =>
          k
            .selectFrom('User')
            .select(['id', 'displayName', 'businessNo'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', userIds as string[])
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              rows as unknown as { id: string; displayName: string; businessNo: string | null }[],
          ),
        )

/**
 * Whether one staff member's accepted authority in this batch covers a
 * participant's frozen anchor.
 *
 * A fragment rather than a query, because the same sentence has to be
 * asked two ways: of one participant before a write, and of every row of
 * a list at once. A reader whose authority stops at one class must be
 * given that class - filtering afterwards would already have read, paged
 * and counted everybody else's people.
 */
export const staffReachOver = (input: {
  tenantId: string
  /** one round, or a column naming it for a list that spans rounds */
  batchId: string | Expression<string>
  userId: string
  /** several codes read as any one of them covering the anchor */
  permissionCode: string | readonly string[]
  anchorNodeId: Expression<string | null>
  anchorPath: Expression<string | null>
}) => {
  const eb = expressionBuilder<Schema>()
  return eb.exists(
    eb
      .selectFrom('BatchAccessSource as bas')
      .innerJoin('RoleGrant as rg', (join) =>
        join.onRef('rg.tenantId', '=', 'bas.tenantId').onRef('rg.id', '=', 'bas.roleAssignmentId'),
      )
      .innerJoin('Role as ro', (join) =>
        join.onRef('ro.tenantId', '=', 'rg.tenantId').onRef('ro.id', '=', 'rg.roleId'),
      )
      .innerJoin('BatchAccessSourcePermission as sp', (join) =>
        join.onRef('sp.tenantId', '=', 'bas.tenantId').onRef('sp.sourceId', '=', 'bas.id'),
      )
      .select('bas.id')
      .where('bas.tenantId', '=', input.tenantId)
      .where('bas.batchId', '=', input.batchId)
      .where('bas.subjectId', '=', input.userId)
      .where('rg.userId', '=', input.userId)
      .where('rg.revokedAt', 'is', null)
      .where((q) =>
        q.or([q('rg.validFrom', 'is', null), q('rg.validFrom', '<=', sql<Date>`now()`)]),
      )
      .where((q) =>
        q.or([q('rg.validUntil', 'is', null), q('rg.validUntil', '>', sql<Date>`now()`)]),
      )
      .where('ro.status', '=', 'active')
      .where((q) =>
        typeof input.permissionCode === 'string'
          ? q('sp.permissionCode', '=', input.permissionCode)
          : q('sp.permissionCode', '=', q.fn.any(q.val([...input.permissionCode]))),
      )
      .where((q) =>
        q.or([
          q('ro.permissionMode', '=', 'all-active'),
          q.exists(
            q
              .selectFrom('RolePermission as rp')
              .innerJoin('Permission as pe', 'pe.id', 'rp.permissionId')
              .select('rp.roleId')
              .whereRef('rp.tenantId', '=', 'ro.tenantId')
              .whereRef('rp.roleId', '=', 'ro.id')
              .whereRef('pe.code', '=', 'sp.permissionCode'),
          ),
        ]),
      )
      .where((q) =>
        q.not(
          q.exists(
            q
              .selectFrom('BatchAccessDeny as dn')
              .select('dn.id')
              .whereRef('dn.tenantId', '=', 'bas.tenantId')
              .whereRef('dn.batchId', '=', 'bas.batchId')
              .whereRef('dn.subjectId', '=', 'bas.subjectId')
              .whereRef('dn.permissionCode', '=', 'sp.permissionCode'),
          ),
        ),
      )
      .where((q) =>
        q.or([
          q('rg.resourceNamespace', 'is', null),
          q.and([
            q('rg.resourceNamespace', '=', 'assessment'),
            q('rg.resourceType', '=', 'batch'),
            q('rg.resourceId', '=', input.batchId),
          ]),
        ]),
      )
      .where((q) =>
        q.or([
          q('rg.orgNodeId', 'is', null),
          q.and([q('rg.coverage', '=', 'self'), q('rg.orgNodeId', '=', input.anchorNodeId)]),
          q.and([
            q('rg.coverage', '=', 'subtree'),
            // ltree containment, PostgreSQL's own operator
            sql<boolean>`${input.anchorPath}::ltree <@ ${q
              .selectFrom('OrgNode as n')
              .select('n.path')
              .whereRef('n.tenantId', '=', 'rg.tenantId')
              .whereRef('n.id', '=', 'rg.orgNodeId')}`,
          ]),
        ]),
      ),
  )
}

export const roleHoldersAt = (tenantId: string, nodeIds: readonly string[]) =>
  nodeIds.length === 0
    ? Effect.succeed(new Map<string, number>())
    : db
        .query((k) =>
          k
            .selectFrom('RoleGrant')
            .select(['orgNodeId'])
            .select([sql<number>`count(distinct user_id)::int`.as('holders')])
            .where('tenantId', '=', tenantId)
            .where('orgNodeId', 'in', nodeIds)
            .groupBy('orgNodeId')
            .execute(),
        )
        .pipe(
          Effect.map(
            (found) =>
              new Map(
                (found as { orgNodeId: string; holders: number }[]).map((row) => [
                  row.orgNodeId,
                  row.holders,
                ]),
              ),
          ),
        )

/** which of these roles hold every permission by their mode, not by naming it */
export const allActiveRoleIds = (tenantId: string, roleIds: readonly string[]) =>
  roleIds.length === 0
    ? Effect.succeed(new Set<string>())
    : db
        .query((k) =>
          k
            .selectFrom('Role')
            .select(['id'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...new Set(roleIds)])
            .where('permissionMode', '=', 'all-active')
            .execute(),
        )
        .pipe(Effect.map((rows) => new Set(rows.map((row) => String(row.id)))))
