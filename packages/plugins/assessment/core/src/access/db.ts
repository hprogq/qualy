import { Effect } from 'effect'
import { type Expression, expressionBuilder, sql } from 'kysely'
import { db, type Schema } from '../db/sql.ts'

// Who may work on a round, and what that rests on.

/**
 * Something of somebody's and a capability, many at once. Told as two lists:
 * what everybody of a large round holds is more than a statement has room to
 * name one parameter at a time.
 */
export type Told = readonly { readonly whose: string; readonly code: string }[]

const asPairs = (pairs: Told) => sql<{ whose: string; code: string }>`(select * from unnest(
  ${pairs.map(({ whose }) => whose)}::uuid[], ${pairs.map(({ code }) => code)}::text[]
) as pair (whose, code))`

/** accepting assignments into this batch, each with the ceiling it comes in at */
export const acceptAccessSources = Effect.fnUntraced(function* (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly origin: 'inherited' | 'explicit'
  readonly acceptedBy: string | null
  /** taken when the organization offered it later, not as the round was set up */
  readonly offeredLater?: boolean
  readonly sources: readonly {
    readonly roleAssignmentId: string
    readonly subjectId: string
    readonly permissions: readonly string[]
    readonly note?: string | null
  }[]
}) {
  const { tenantId, batchId, origin, acceptedBy, sources } = input
  if (sources.length === 0) return
  const made = yield* db.query((k) =>
    k
      .insertInto('BatchAccessSource')
      .columns([
        'tenantId',
        'batchId',
        'roleAssignmentId',
        'subjectId',
        'origin',
        'acceptedBy',
        'note',
      ] as never)
      .expression(
        k
          .selectFrom(
            sql<{ assignment: string; subject: string; note: string | null }>`(select * from unnest(
              ${sources.map(({ roleAssignmentId }) => roleAssignmentId)}::uuid[],
              ${sources.map(({ subjectId }) => subjectId)}::uuid[],
              ${sources.map(({ note }) => note ?? null)}::text[]
            ) as given (assignment, subject, note))`.as('given'),
          )
          .select([
            sql`${tenantId}::uuid`.as('t'),
            sql`${batchId}::uuid`.as('b'),
            'given.assignment',
            'given.subject',
            sql`${origin}::text`.as('origin'),
            sql`${acceptedBy}::uuid`.as('by'),
            'given.note',
          ]) as never,
      )
      .returning(['id', 'roleAssignmentId'])
      .execute(),
  )
  const idOf = new Map(made.map((row) => [row.roleAssignmentId, row.id]))
  yield* acceptPermissions({
    tenantId,
    acceptedBy,
    offeredLater: input.offeredLater ?? false,
    accepted: sources.flatMap(({ roleAssignmentId, permissions }) =>
      permissions.map((code) => ({ whose: idOf.get(roleAssignmentId)!, code })),
    ),
  })
})

/**
 * Raising the ceilings of sources. What was accepted before and lost since is
 * accepted again from now on, and what was read about its loss with it.
 */
export const acceptPermissions = (input: {
  readonly tenantId: string
  readonly acceptedBy: string | null
  readonly offeredLater: boolean
  /** by the source */
  readonly accepted: Told
}) =>
  input.accepted.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchAccessSourcePermission')
            .columns([
              'tenantId',
              'sourceId',
              'permissionCode',
              'acceptedBy',
              'offeredLater',
            ] as never)
            .expression(
              k
                .selectFrom(asPairs(input.accepted).as('pair'))
                .select([
                  sql`${input.tenantId}::uuid`.as('t'),
                  'pair.whose',
                  'pair.code',
                  sql`${input.acceptedBy}::uuid`.as('by'),
                  sql`${input.offeredLater}::boolean`.as('later'),
                ]) as never,
            )
            .onConflict((conflict) =>
              conflict.columns(['tenantId', 'sourceId', 'permissionCode']).doUpdateSet({
                createdAt: sql`now()`,
                acceptedBy: input.acceptedBy,
                offeredLater: input.offeredLater,
                readAt: null,
                readBy: null,
              } as never),
            )
            .execute(),
        )
        .pipe(Effect.asVoid)

/** it is known that these were lost, and to whom that is known */
export const markLossesRead = (input: {
  readonly tenantId: string
  /** by the source */
  readonly lost: Told
  readonly by: string
}) =>
  db.query((k) =>
    k
      .updateTable('BatchAccessSourcePermission')
      .from(asPairs(input.lost).as('pair'))
      .set({ readAt: sql`now()`, readBy: input.by } as never)
      .where('BatchAccessSourcePermission.tenantId', '=', input.tenantId)
      .whereRef('BatchAccessSourcePermission.sourceId', '=', 'pair.whose')
      .whereRef('BatchAccessSourcePermission.permissionCode', '=', 'pair.code')
      .where('BatchAccessSourcePermission.readAt', 'is', null)
      .execute(),
  )

/** what the organization offers with assignments and this round does not take */
export const refuseOffers = (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly refused: readonly {
    readonly roleAssignmentId: string
    readonly subjectId: string
    readonly code: string
  }[]
  readonly reason: string | null
  readonly by: string
}) =>
  db.query((k) =>
    k
      .insertInto('BatchAccessRefusal')
      .columns([
        'tenantId',
        'batchId',
        'roleAssignmentId',
        'subjectId',
        'permissionCode',
        'reason',
        'createdBy',
      ] as never)
      .expression(
        k
          .selectFrom(
            sql<{ assignment: string; subject: string; code: string }>`(select * from unnest(
              ${input.refused.map(({ roleAssignmentId }) => roleAssignmentId)}::uuid[],
              ${input.refused.map(({ subjectId }) => subjectId)}::uuid[],
              ${input.refused.map(({ code }) => code)}::text[]
            ) as offer (assignment, subject, code))`.as('offer'),
          )
          .select([
            sql`${input.tenantId}::uuid`.as('t'),
            sql`${input.batchId}::uuid`.as('b'),
            'offer.assignment',
            'offer.subject',
            'offer.code',
            sql`${input.reason}::text`.as('why'),
            sql`${input.by}::uuid`.as('by'),
          ]) as never,
      )
      // one that answered an offer since withdrawn answers the one that stands now
      .onConflict((conflict) =>
        conflict
          .columns(['tenantId', 'batchId', 'roleAssignmentId', 'permissionCode'])
          .doUpdateSet({
            reason: input.reason,
            createdBy: input.by,
            createdAt: sql`now()`,
          } as never),
      )
      .execute(),
  )

/** and what is waited with again, or taken after all */
export const dropRefusals = (input: {
  readonly tenantId: string
  readonly batchId: string
  /** by the assignment */
  readonly offers: Told
}) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessRefusal')
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where(sql<boolean>`(role_assignment_id, permission_code) in ${asPairs(input.offers)}`)
      .execute(),
  )

/** appointments of this round's own, each replaced by one that runs until another time */
export const repointSources = (
  tenantId: string,
  sources: readonly { readonly sourceId: string; readonly roleAssignmentId: string }[],
) =>
  db.query((k) =>
    k
      .updateTable('BatchAccessSource')
      .from(
        sql<{ source: string; assignment: string }>`(select * from unnest(
          ${sources.map(({ sourceId }) => sourceId)}::uuid[],
          ${sources.map(({ roleAssignmentId }) => roleAssignmentId)}::uuid[]
        ) as one (source, assignment))`.as('one'),
      )
      .set({ roleAssignmentId: sql`one.assignment` } as never)
      .where('BatchAccessSource.tenantId', '=', tenantId)
      .whereRef('BatchAccessSource.id', '=', 'one.source')
      .execute(),
  )

/** turning something off for people, whoever gave it to them; what is off already keeps its reason */
export const turnOff = (input: {
  readonly tenantId: string
  readonly batchId: string
  /** by the person */
  readonly off: Told
  readonly reason: string | null
  readonly by: string
}) =>
  input.off.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchAccessDeny')
            .columns([
              'tenantId',
              'batchId',
              'subjectId',
              'permissionCode',
              'createdBy',
              'reason',
            ] as never)
            .expression(
              k
                .selectFrom(asPairs(input.off).as('pair'))
                .select([
                  sql`${input.tenantId}::uuid`.as('t'),
                  sql`${input.batchId}::uuid`.as('b'),
                  'pair.whose',
                  'pair.code',
                  sql`${input.by}::uuid`.as('by'),
                  sql`${input.reason}::text`.as('why'),
                ]) as never,
            )
            .onConflict((conflict) => conflict.doNothing())
            .execute(),
        )
        .pipe(Effect.asVoid)

/** and on again */
export const turnOn = (input: {
  tenantId: string
  batchId: string
  userIds: readonly string[]
  codes: readonly string[]
}) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessDeny')
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where('subjectId', 'in', [...input.userIds])
      .where('permissionCode', 'in', [...input.codes])
      .execute(),
  )

/**
 * The assignments this batch made itself.
 *
 * They exist only for this batch, and the batch's record of them is their
 * one way out: the general revocation refuses a grant bound to a resource.
 * So whatever lets go of such records - removing the batch - revokes the
 * assignments in the same transaction.
 */
export const explicitAssignments = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessSource as s')
        .select('s.roleAssignmentId')
        .where('s.tenantId', '=', tenantId)
        .where('s.batchId', '=', batchId)
        .where('s.origin', '=', 'explicit')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.roleAssignmentId)))

/**
 * This batch's records of its own appointments whose assignment has since run
 * out or been withdrawn, where one of these was made for the same person in
 * the same role at the same unit: what a new appointment replaces.
 */
export const dropRenewedSources = (input: {
  readonly tenantId: string
  readonly batchId: string
  /** the assignments just made */
  readonly by: readonly string[]
}) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessSource')
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where('origin', '=', 'explicit')
      .where(
        'roleAssignmentId',
        'in',
        sql<string>`(
          select old.id from role_grants old
            join role_grants made
              on made.tenant_id = old.tenant_id and made.user_id = old.user_id
             and made.role_id = old.role_id and made.org_node_id = old.org_node_id
             and made.id <> old.id
           where old.tenant_id = ${input.tenantId} and old.resource_id = ${input.batchId}
             and made.id = any(${[...input.by]}::uuid[])
             and (old.revoked_at is not null or old.valid_until <= now())
        )`,
      )
      .execute(),
  )

export const dropAccessSources = (tenantId: string, sourceIds: readonly string[]) =>
  db.query((k) =>
    k
      .deleteFrom('BatchAccessSource')
      .where('tenantId', '=', tenantId)
      .where('id', '=', sql<string>`any(${[...sourceIds]}::uuid[])`)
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
 * The organization has not taken a capability out of the role since the round
 * said yes to it. It may carry it again by now; that is a new offer, which
 * nobody has accepted (§32.124). `sp` is what was accepted, `ro` the role.
 */
export const stillAsAccepted = () => sql<boolean>`not exists (
  select 1 from role_permission_withdrawals w
   where w.tenant_id = ro.tenant_id and w.role_id = ro.id
     and w.permission_code = sp.permission_code and w.withdrawn_at >= sp.created_at)`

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
      .where(stillAsAccepted())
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
