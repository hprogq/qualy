import { likeContains, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { Effect } from 'effect'
import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import {
  expressionBuilder,
  sql,
  type Expression,
  type ExpressionBuilder,
  type Kysely,
  type OrderByModifiers,
  type RawBuilder,
} from 'kysely'
import { scopeCoverage, type AuthorizationScope } from '@qualy/rbac-contract'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { entities } from '../db/entities.ts'

// What assessment's queries may reach: its own tables plus org's, auth's and
// rbac's, because the roster freezes org positions, enrolls auth users, and
// the chain precheck (and later, stage membership) joins role grants; the
// descriptor declares database dependencies on all three.
//
// Instants cross this boundary as epoch milliseconds, extracted in sql: the
// engine reasons in numbers, and the driver's string format for timestamptz
// is not a contract worth parsing.

const closure = [...orgEntities, ...authEntities, ...rbacEntities, ...entities] as const

export const db = Db.scope(closure)

/** the tables the closure names, for a predicate that builds its own subquery */
export type Schema = ScopedKysely<typeof closure> extends Kysely<infer Tables> ? Tables : never

/** a timestamptz column as epoch milliseconds, exact at our precision */
const epoch = (column: string) =>
  sql<number | null>`(extract(epoch from ${sql.ref(column)}) * 1000)::float8`

/**
 * An instant as the row hands it over, normalized to epoch milliseconds.
 *
 * The scoped kysely hydrates result columns through the entity metadata, so
 * an epoch alias that happens to share a datetime property's name comes back
 * as a Date - handing that to the engine turned addition into string
 * concatenation. Normalizing here keeps the numeric contract honest whatever
 * the hydration does.
 */
const msOf = (value: unknown): number | null =>
  value == null ? null : value instanceof Date ? value.getTime() : Number(value)

/** an epoch-millisecond instant as a bindable timestamptz value */
const instant = (ms: number) => sql<Date>`to_timestamp(${ms} / 1000.0)`

const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`

/** a bound list of ids as the uuid[] = any() compares against */
const uuids = (ids: readonly string[]) => sql<readonly string[]>`${[...ids]}::uuid[]`

/**
 * Serializes this plugin's structural writes with org's, auth's and rbac's.
 *
 * A round's anchors and its appointments stand on units: a unit is binned
 * under this lock after asking, under it, what still stands there. A write
 * on an existing batch that holds both takes the batch's own lock first and
 * this one after it - a roster write here, an appointment or a revocation
 * inside rbac, which takes this lock itself - because every other write on
 * the batch holds the batch's lock while its inserts ask for a key share on
 * the tenant row, and the other order would have each wait on the other.
 * Creating a batch takes only this one: there is no batch yet to wait on.
 */
export const lockTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('locked'))
      .where('id', '=', tenantId)
      .forUpdate()
      .execute(),
  )

/** serializes writes on one batch; also how "does it exist" is asked before one */
export const lockBatch = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(['id', 'status', 'configRevision', 'scoreGroupsVersion'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .forUpdate()
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export interface BatchRow {
  id: string
  name: string
  descriptionMd: string | null
  materialRange: string
  timezone: string
  status: string
  configRevision: number
  currentPhaseId: string | null
  /** what that phase is called, so a list can say where a batch has got to */
  currentPhaseName: string | null
  /** people currently on the roster; zero until the batch is activated */
  participantCount: number
  createdAt: number
  /** {reject?: string[], escalate?: string[]} as configured on the batch */
  reviewReasons: unknown
  /** whether the reader this row was selected for may administer it */
  manageable: boolean
}

/** a builder for predicates over the batch row a query reads unaliased */
const batchRow = () => expressionBuilder<Schema, 'AssessmentBatch'>()

/** what the batch's current phase is called, beside the batch row */
const currentPhaseName = (eb: ExpressionBuilder<Schema, 'AssessmentBatch'>) =>
  eb
    .selectFrom('BatchPhase as p')
    .select('p.displayName')
    .whereRef('p.tenantId', '=', 'AssessmentBatch.tenantId')
    .whereRef('p.id', '=', 'AssessmentBatch.currentPhaseId')

const batchSelection = (k: Parameters<Parameters<typeof db.query>[0]>[0]) =>
  k
    .selectFrom('AssessmentBatch')
    .select([
      'id',
      'name',
      'descriptionMd',
      'timezone',
      'status',
      'configRevision',
      'currentPhaseId',
      'reviewReasons',
    ])
    .select((eb) => [
      eb.cast<string>('materialRange', 'text').as('materialRange'),
      epoch('created_at').as('createdAt'),
      eb
        .selectFrom('BatchParticipant as bp')
        .select((count) => count.fn.countAll<string>().as('n'))
        .whereRef('bp.tenantId', '=', 'AssessmentBatch.tenantId')
        .whereRef('bp.batchId', '=', 'AssessmentBatch.id')
        .where('bp.status', '=', 'active')
        .as('participantCount'),
      // the first thing anybody asks of a running batch is where it has got
      // to, and an id does not answer that
      currentPhaseName(eb).as('currentPhaseName'),
    ])

const toBatchRow = (row: Record<string, unknown>): BatchRow =>
  ({
    ...row,
    createdAt: msOf(row.createdAt),
    participantCount: Number(row.participantCount ?? 0),
    manageable: row.manageable === true,
  }) as BatchRow

export const oneBatch = (
  tenantId: string,
  batchId: string,
  viewer?: { held: AuthorizationScope },
) =>
  db
    .query((k) =>
      (viewer === undefined
        ? batchSelection(k).select(sql<boolean>`false`.as('manageable'))
        : batchSelection(k).select(withinReach(viewer.held).as('manageable'))
      )
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : toBatchRow(row as never))))

/**
 * A batch every one of whose people stands inside this person's reach.
 *
 * The roster is the batch's only population, so it is also the only thing
 * administration can be measured against: managing a round means managing
 * everybody in it. A round nobody has been added to yet is reachable by
 * anyone holding the permission at all - there is nothing yet to be outside
 * of, and a draft its author could not open would be unusable.
 */
/**
 * A batch this person administers: the units it is run from, and everybody
 * on it today.
 *
 * Both halves are needed, and neither is enough on its own. Containment of
 * the roster alone is vacuously true of a round with nobody in it, which made
 * an empty draft everybody's - including an administrator of some other
 * college, who could then fill it with their own people. The frozen anchors
 * are what an empty round still belongs to; the roster is what it has become.
 */
export const withinReach = (held: AuthorizationScope) => {
  const eb = batchRow()
  if (held.tenantWide) return eb.lit(true)
  if (held.anchors.length === 0) return eb.lit(false)
  const anchors = () =>
    eb
      .selectFrom('BatchManagementAnchor as ma')
      .whereRef('ma.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('ma.batchId', '=', 'AssessmentBatch.id')
  const roster = () =>
    eb
      .selectFrom('BatchParticipant as bp')
      .whereRef('bp.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('bp.batchId', '=', 'AssessmentBatch.id')
      .where('bp.status', '=', 'active')
  return eb.and([
    eb.not(
      eb.exists(
        anchors()
          .innerJoin('OrgNode as mn', (join) =>
            join.onRef('mn.tenantId', '=', 'ma.tenantId').onRef('mn.id', '=', 'ma.orgNodeId'),
          )
          .select('ma.orgNodeId')
          .where((q) =>
            q.not(
              scopeCoverage(held, {
                id: q.ref('mn.id'),
                tenantId: q.ref('mn.tenantId'),
                path: q.ref('mn.path'),
              }),
            ),
          ),
      ),
    ),
    eb.not(
      eb.exists(
        roster()
          .select('bp.id')
          .where((q) =>
            q.not(
              scopeCoverage(held, {
                id: q.ref('bp.assessmentAnchorNodeId'),
                tenantId: q.ref('bp.tenantId'),
                path: q.ref('bp.anchorPath'),
              }),
            ),
          ),
      ),
    ),
    // and it has to belong to somewhere: a round with no boundary and
    // nobody on it is nobody's, and "nobody's" must not resolve to
    // "anybody holding the permission somewhere". Tenant-wide authority
    // reads it above; a scoped administrator does not.
    eb.or([eb.exists(anchors().select('ma.orgNodeId')), eb.exists(roster().select('bp.id'))]),
  ])
}

/**
 * Whether a stage of this round has actually begun, by the clock.
 *
 * The same question the gate asks, asked the same way: a stage is in effect
 * from its own instant, whether or not the sweeper has got round to writing
 * that down. Reading the materialized projection instead left a window every
 * morning in which the stage had opened its actions and the round it belongs
 * to was still invisible.
 *
 * Stages that began before the round was last closed count too (ruling of
 * 2026-09-25 #27): a round reopened for a stage still to come has already
 * happened once, and waiting for its next stage does not take back what its
 * participants filed and were scored in it.
 */
const hasBegun = () => {
  const eb = batchRow()
  return eb.exists(
    eb
      .selectFrom('BatchPhase as ph')
      .select('ph.id')
      .whereRef('ph.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('ph.batchId', '=', 'AssessmentBatch.id')
      .where((q) =>
        q(q.fn.coalesce('ph.actualEntryAt', 'ph.plannedEntryAt'), '<=', sql<Date>`now()`),
      ),
  )
}

/**
 * A batch a participant is in, or was in.
 *
 * Any membership row, not only a live one (§32.56). Being taken off the list
 * ends what somebody may do in the round; it does not unsay that they were in
 * it, and everything they filed while they were is still theirs to look at.
 * What they may still DO is a different question, asked of a different query
 * (activeParticipantByUser) and answered by the authority layer.
 *
 * They are told about the round when it begins - a date in the diary is a
 * plan its administrators are still writing - and they keep it afterwards: a
 * round is archived to stop the work, not to take back what happened in it.
 */
const isParticipant = (userId: string) => {
  const eb = batchRow()
  return eb.and([
    eb.or([
      eb('AssessmentBatch.status', '=', 'archived'),
      eb.and([eb('AssessmentBatch.status', '=', 'active'), hasBegun()]),
    ]),
    eb.exists(
      eb
        .selectFrom('BatchParticipant as bp')
        .select('bp.id')
        .whereRef('bp.tenantId', '=', 'AssessmentBatch.tenantId')
        .whereRef('bp.batchId', '=', 'AssessmentBatch.id')
        .where('bp.userId', '=', userId),
    ),
  ])
}

/**
 * A batch somebody works on, measured by what they can actually do in it.
 *
 * The same arithmetic the batch's own authority uses - what the assignment
 * still carries, intersected with what this batch accepted, minus what it
 * has taken back - rather than a shorter question about whether the grant
 * looks alive. A member of staff whose role has since lost every capability
 * this round accepted has no authority here, and reading the round is one of
 * the things authority is for.
 */
export const isStaff = (userId: string) => {
  const eb = batchRow()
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
      .whereRef('bas.tenantId', '=', 'AssessmentBatch.tenantId')
      .whereRef('bas.batchId', '=', 'AssessmentBatch.id')
      .where('bas.subjectId', '=', userId)
      .where('rg.userId', '=', userId)
      .where('rg.revokedAt', 'is', null)
      .where((q) =>
        q.or([q('rg.validFrom', 'is', null), q('rg.validFrom', '<=', sql<Date>`now()`)]),
      )
      .where((q) =>
        q.or([q('rg.validUntil', 'is', null), q('rg.validUntil', '>', sql<Date>`now()`)]),
      )
      .where('ro.status', '=', 'active')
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
      ),
  )
}

/**
 * What one person may see of the batches.
 *
 * Three separate ways in, each with its own rule: administering the whole
 * roster, working on it under an authority that still stands, or being in it
 * once it has begun. They were one predicate before, and the shortest of the
 * three quietly decided the other two.
 */
export const visibleTo = (viewer: { held: AuthorizationScope; userId: string }) =>
  batchRow().or([withinReach(viewer.held), isStaff(viewer.userId), isParticipant(viewer.userId)])

/** whether one batch is one this person may read at all */
export const batchVisibleTo = (
  tenantId: string,
  batchId: string,
  viewer: { held: AuthorizationScope; userId: string },
) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(sql<boolean>`true`.as('visible'))
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .where(visibleTo(viewer))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether this batch is one this person administers - the same question the
 * list answers when it projects `manageable`, asked of one row.
 *
 * It exists so that the write guard cannot ask it any other way. Deciding
 * administration a second time from the anchors as bare node ids gave a
 * different answer the moment org moved a unit: a participant's anchor_path
 * is frozen where org_nodes.path is live, so one relocation left the round
 * listed and manageable for one administrator whose every write was refused,
 * and writable by another who could not see it at all.
 *
 * null when there is no such batch: nothing here can say whose it is, and the
 * caller decides whether that is a refusal or a not-found.
 */
export const batchWithinReach = (tenantId: string, batchId: string, held: AuthorizationScope) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(withinReach(held).as('reachable'))
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : row.reachable === true)))

/** the filters the list and its count share, beyond the keyset window */
const batchFilters = <Q extends { where: (...args: never[]) => Q }>(
  query: Q,
  filter: { status?: string; q?: string },
): Q => {
  let found = query
  if (filter.status !== undefined) {
    found = found.where(...(['status', '=', filter.status] as never[]))
  }
  if (filter.q !== undefined) {
    // a plain substring match; wildcards in the input stay literal
    found = found.where(...(['name', 'ilike', likeContains(filter.q)] as never[]))
  }
  return found
}

/** how many batches match, for a list a person navigates by page number */
export const countBatches = (
  tenantId: string,
  viewer: { held: AuthorizationScope; userId: string },
  filter: { status?: string; q?: string },
) =>
  db
    .query((k) =>
      batchFilters(
        k
          .selectFrom('AssessmentBatch')
          .select(({ fn }) => fn.countAll<string>().as('total'))
          .where('tenantId', '=', tenantId)
          .where(visibleTo(viewer)),
        filter,
      ).executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.total)))

/** the same universe split by status, for the filter chips' numbers */
export const countBatchesByStatus = (
  tenantId: string,
  viewer: { held: AuthorizationScope; userId: string },
  filter: { q?: string },
) =>
  db
    .query((k) =>
      batchFilters(
        k
          .selectFrom('AssessmentBatch')
          .select('status')
          .select(({ fn }) => fn.countAll<string>().as('total'))
          .where('tenantId', '=', tenantId)
          .where(visibleTo(viewer))
          .groupBy('status'),
        filter,
      ).execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const counts = { draft: 0, active: 0, archived: 0 }
        for (const row of rows) {
          if (row.status in counts) counts[row.status as keyof typeof counts] = Number(row.total)
        }
        return counts
      }),
    )

/**
 * At most `limit` clock-active rounds this person may see, newest first.
 *
 * A round is in hand only when a phase began after its most recent closure.
 * Keeping that predicate and the limit in SQL makes the home projection a
 * bounded query rather than fetching every stored-active round and trimming
 * the encoded answer afterwards. The service still derives the exact phase
 * and timeline from the selected rows so it agrees with the ordinary list.
 */
export const runningBatchesVisibleTo = (
  tenantId: string,
  viewer: { held: AuthorizationScope; userId: string },
  now: number,
  limit: number,
) =>
  db
    .query((k) =>
      batchSelection(k)
        .select(withinReach(viewer.held).as('manageable'))
        .where('tenantId', '=', tenantId)
        .where('status', '=', 'active')
        .where(visibleTo(viewer))
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('BatchPhase as ph')
              .select('ph.id')
              .whereRef('ph.tenantId', '=', 'AssessmentBatch.tenantId')
              .whereRef('ph.batchId', '=', 'AssessmentBatch.id')
              .where((q) => {
                const entry = q.fn.coalesce('ph.actualEntryAt', 'ph.plannedEntryAt')
                // begun, and begun after the round was last closed, if it ever was
                const lastArchived = q
                  .selectFrom('BatchLifecycleEvent as event')
                  .select((agg) => agg.fn.max('event.occurredAt').as('at'))
                  .whereRef('event.tenantId', '=', 'AssessmentBatch.tenantId')
                  .whereRef('event.batchId', '=', 'AssessmentBatch.id')
                  .where('event.kind', '=', 'archived')
                return q.and([
                  q(entry, '<=', new Date(now)),
                  q(entry, '>', q.fn.coalesce(lastArchived, sql<Date>`'-infinity'::timestamptz`)),
                ])
              }),
          ),
        )
        .orderBy('createdAt', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        (rows as unknown as Record<string, unknown>[]).map((row) => toBatchRow(row)),
      ),
    )

/** The requested active page rows, still authorization-filtered in SQL. */
export const activeBatchesVisibleByIds = (
  tenantId: string,
  viewer: { held: AuthorizationScope; userId: string },
  batchIds: readonly string[],
) =>
  batchIds.length === 0
    ? Effect.succeed([] as BatchRow[])
    : db
        .query((k) =>
          batchSelection(k)
            .select(withinReach(viewer.held).as('manageable'))
            .where('tenantId', '=', tenantId)
            .where('status', '=', 'active')
            .where('id', 'in', batchIds as string[])
            .where(visibleTo(viewer))
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            (rows as unknown as Record<string, unknown>[]).map((row) => toBatchRow(row)),
          ),
        )

/**
 * One page of the batches this person may see, newest first. The
 * authorization scope is pushed into the statement: the database intersects,
 * nothing is fetched and filtered.
 */
export const listBatchesPage = (
  tenantId: string,
  viewer: { held: AuthorizationScope; userId: string },
  filter: {
    status?: string
    q?: string
    after?: { createdAt: string; id: string }
    limit: number
    offset?: number
  },
) =>
  db
    .query((k) => {
      let query = batchFilters(
        batchSelection(k)
          .select(withinReach(viewer.held).as('manageable'))
          // The column as postgres writes it, for the cursor alone.
          // `createdAt` is epoch milliseconds for arithmetic, and a resume
          // point rounded to the millisecond skips every row written inside
          // the one it names - which is all of them, when a bulk insert gives
          // a whole page the transaction's single `now()`. Aliased away from
          // the entity's own property name so it comes back a string.
          .select(sql<string>`assessment_batches.created_at::text`.as('cursorAt'))
          .where('tenantId', '=', tenantId)
          .where(visibleTo(viewer)),
        filter,
      )
      if (filter.after !== undefined) {
        query = query.where(
          sql<boolean>`(assessment_batches.created_at, assessment_batches.id)
            < (${filter.after.createdAt}::timestamptz, ${filter.after.id}::uuid)`,
        )
      }
      return query
        .orderBy('createdAt', 'desc')
        .orderBy('id', 'desc')
        .limit(filter.limit)
        .offset(filter.offset ?? 0)
        .execute()
    })
    .pipe(
      Effect.map((found) =>
        (found as unknown as Record<string, unknown>[]).map((row) => ({
          ...toBatchRow(row),
          cursorAt: String(row.cursorAt),
        })),
      ),
    )

/**
 * The rounds one person is or was in, newest membership first, among those
 * the reader may see at all. The visibility predicate is the batch list's
 * own, pushed into the statement: nothing is fetched and then filtered.
 *
 * Except that being in a round with somebody is not a way in to their
 * membership (ruling of 2026-09-25 #21): asked about anybody else, only
 * administering the round or working on it counts.
 */
export const userBatchesPage = (
  tenantId: string,
  userId: string,
  viewer: { held: AuthorizationScope; userId: string },
  filter: { page?: number; limit: number },
) =>
  db
    .query(async (k) => {
      const query = k
        .selectFrom('BatchParticipant as bp')
        .innerJoin('AssessmentBatch', (join) =>
          join
            .onRef('AssessmentBatch.tenantId', '=', 'bp.tenantId')
            .onRef('AssessmentBatch.id', '=', 'bp.batchId'),
        )
        .leftJoin('OrgNode as n', (join) =>
          join
            .onRef('n.tenantId', '=', 'bp.tenantId')
            .onRef('n.id', '=', 'bp.assessmentAnchorNodeId'),
        )
        .select([
          'bp.id as membershipId',
          'bp.status as membershipStatus',
          'bp.includedAt',
          'bp.excludedAt',
          'n.name as anchorNodeName',
          'AssessmentBatch.id as batchId',
          'AssessmentBatch.name',
          'AssessmentBatch.status',
          'AssessmentBatch.timezone',
          'AssessmentBatch.currentPhaseId',
        ])
        .select((eb) => [
          eb.cast<string>('AssessmentBatch.materialRange', 'text').as('materialRange'),
          currentPhaseName(eb).as('currentPhaseName'),
          withinReach(viewer.held).as('manageable'),
        ])
        .where('bp.tenantId', '=', tenantId)
        .where('bp.userId', '=', userId)
        .where(
          userId === viewer.userId
            ? visibleTo(viewer)
            : batchRow().or([withinReach(viewer.held), isStaff(viewer.userId)]),
        )
      const counted = await query
        .clearSelect()
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .executeTakeFirstOrThrow()
      const total = Number(counted.count)
      const window = pageWindow(filter.page ?? 1, filter.limit, total)
      const items = await query
        .orderBy('bp.includedAt', 'desc')
        .orderBy('bp.id', 'desc')
        .limit(filter.limit)
        .offset(window.offset)
        .execute()
      return { items, total, page: window.page, pageSize: filter.limit }
    })
    .pipe((effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }))

export type UserBatchRow = Effect.Success<ReturnType<typeof userBatchesPage>>['items'][number]

/**
 * What one person filed, newest first, each claim only when the reader may
 * read that claim (ruling of 2026-09-25 #21), pushed into the statement:
 * the claim's own person, and for a claim handed in, whoever administers
 * its round or may view all claims or re-determine over its participant.
 *
 * Three of the four doors `mayReadEntry` asks, not all four. The fourth -
 * a recorder reading an administrative fact over the people they record
 * on - is a reading with a task behind it, and the task is on the record
 * page; listing somebody's claims here has none (ruling of 2026-09-29).
 * Working on a round in any other capacity, or merely being in it, reads
 * none of its claims, and no door but the first opens onto a draft never
 * handed in.
 */
export const userEntriesPage = (
  tenantId: string,
  userId: string,
  viewer: { held: AuthorizationScope; userId: string },
  filter: { page?: number; limit: number },
) =>
  db
    .query(async (k) => {
      const query = k
        .selectFrom('Entry as e')
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .innerJoin('AssessmentBatch', (join) =>
          join
            .onRef('AssessmentBatch.tenantId', '=', 'e.tenantId')
            .onRef('AssessmentBatch.id', '=', 'e.batchId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .select([
          'e.id',
          'e.batchId',
          'AssessmentBatch.name as batchName',
          'e.itemId',
          'i.title as itemTitle',
          'e.status',
          'e.source',
          'e.createdAt',
          'e.updatedAt',
        ])
        .where('e.tenantId', '=', tenantId)
        .where('bp.userId', '=', userId)
        .where((eb) => {
          const reachOver = (permissionCode: readonly string[]) =>
            staffReachOver({
              tenantId,
              batchId: eb.ref('e.batchId'),
              userId: viewer.userId,
              permissionCode,
              anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
              anchorPath: eb.ref('bp.anchorPath'),
            })
          return eb.or([
            eb('bp.userId', '=', viewer.userId),
            eb.and([
              eb('e.lastSubmittedRevisionId', 'is not', null),
              eb.or([
                withinReach(viewer.held),
                reachOver(['assessment.entry.read-all', 'assessment.entry.redetermine']),
              ]),
            ]),
          ])
        })
      const counted = await query
        .clearSelect()
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .executeTakeFirstOrThrow()
      const total = Number(counted.count)
      const window = pageWindow(filter.page ?? 1, filter.limit, total)
      const items = await query
        .orderBy('e.createdAt', 'desc')
        .orderBy('e.id', 'desc')
        .limit(filter.limit)
        .offset(window.offset)
        .execute()
      return { items, total, page: window.page, pageSize: filter.limit }
    })
    .pipe((effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }))

export type UserEntryRow = Effect.Success<ReturnType<typeof userEntriesPage>>['items'][number]

/**
 * Whether the database knows this zone by name.
 *
 * The zone is bound into `AT TIME ZONE` wherever a round's day boundaries are
 * worked out, so the database is the one whose answer counts: the platform's
 * own zone list accepts offsets PostgreSQL reads with the opposite sign, and
 * legacy aliases it does not know at all.
 */
export const knownTimeZone = (zone: string) =>
  db
    .query((k) =>
      k
        .selectNoFrom(
          sql<boolean>`exists (select 1 from pg_timezone_names where name = ${zone})`.as('known'),
        )
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.known === true))

export const insertBatch = (input: {
  tenantId: string
  name: string
  descriptionMd: string | null
  materialStart: string
  materialEnd: string
  timezone?: string
  /** the reason lists this batch opens with; its own to edit from here on */
  reviewReasons: { reject: readonly string[]; escalate: readonly string[] }
}) =>
  db.query((k) =>
    k
      .insertInto('AssessmentBatch')
      .values({
        tenantId: input.tenantId,
        name: input.name,
        descriptionMd: input.descriptionMd,
        materialRange: sql`daterange(${input.materialStart}::date, ${input.materialEnd}::date)`,
        reviewReasons: sql`${JSON.stringify(input.reviewReasons)}::jsonb`,
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow(),
  )

/** idempotent replacement of the population definition */
/**
 * The distinct units the people in a batch stand at, as frozen when they were
 * added. What a round is anchored to, now that nothing else is.
 */
/** the units a round is administered from, frozen when it was created */
export const managementAnchors = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchManagementAnchor')
        .select('orgNodeId')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.orgNodeId)))

export const insertManagementAnchors = (
  tenantId: string,
  batchId: string,
  orgNodeIds: readonly string[],
) =>
  orgNodeIds.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchManagementAnchor')
            .values(
              [...new Set(orgNodeIds)].map((orgNodeId) => ({
                tenantId,
                batchId,
                orgNodeId,
              })) as never,
            )
            .onConflict((conflict) => conflict.doNothing())
            .execute(),
        )
        .pipe(Effect.asVoid)

export const rosterAnchors = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select('assessmentAnchorNodeId')
        .distinct()
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.assessmentAnchorNodeId)))

/** Exact stage anchors in active participants' frozen lineages. */
export const reviewMembershipNodes = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select((eb) =>
          sql<readonly { readonly nodeId: string }[]>`${eb.ref('anchorLineage')}`.as('lineage'),
        )
        .distinct()
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => [
        ...new Set(rows.flatMap((row) => row.lineage.map((step) => step.nodeId))),
      ]),
    )

export const nodesByIds = (tenantId: string, nodeIds: readonly string[]) =>
  nodeIds.length === 0
    ? Effect.succeed([] as { id: string; path: string }[])
    : db
        .query((k) =>
          k
            .selectFrom('OrgNode')
            .select(['id', 'path'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', nodeIds)
            // what a round or a grant newly points at has to be standing
            .where('deletedAt', 'is', null)
            .execute(),
        )
        .pipe(Effect.map((found) => found as { id: string; path: string }[]))

export const updateBatchFields = (
  tenantId: string,
  batchId: string,
  fields: {
    name?: string
    descriptionMd?: string | null
    materialStart?: string
    materialEnd?: string
    timezone?: string
    status?: string
    reviewReasons?: { reject: readonly string[]; escalate: readonly string[] }
  },
) =>
  db.query((k) =>
    k
      .updateTable('AssessmentBatch')
      .set({
        ...(fields.name !== undefined ? { name: fields.name } : {}),
        ...(fields.descriptionMd !== undefined ? { descriptionMd: fields.descriptionMd } : {}),
        ...(fields.materialStart !== undefined
          ? {
              materialRange: sql`daterange(${fields.materialStart}::date, ${fields.materialEnd}::date)`,
            }
          : {}),
        ...(fields.timezone !== undefined ? { timezone: fields.timezone } : {}),
        ...(fields.status !== undefined ? { status: fields.status } : {}),
        ...(fields.reviewReasons !== undefined
          ? { reviewReasons: sql`${JSON.stringify(fields.reviewReasons)}::jsonb` }
          : {}),
        updatedAt: sql`now()`,
      } as never)
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )

export const setCurrentPhase = (tenantId: string, batchId: string, phaseId: string | null) =>
  db.query((k) =>
    k
      .updateTable('AssessmentBatch')
      .set({ currentPhaseId: phaseId, updatedAt: sql`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )

export const bumpConfigRevision = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .updateTable('AssessmentBatch')
        .set({ configRevision: sql`config_revision + 1`, updatedAt: sql`now()` })
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .returning('configRevision')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.configRevision))

export const insertConfigEvent = (input: {
  tenantId: string
  batchId: string
  revision: number
  actorId: string | null
  diff: Record<string, unknown>
  reason: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('BatchConfigRevision')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        revision: input.revision,
        actorId: input.actorId,
        diff: jsonb(input.diff),
        reason: input.reason,
      } as never)
      .execute(),
  )

// --- phases ---

export interface PhaseRow {
  id: string
  ordinal: number
  phaseKey: string
  displayName: string
  description: string
  entryNote: string
  plannedEntryAt: number | null
  actualEntryAt: number | null
  permissionProfile: readonly string[]
  sourceTemplateId: string | null
  sourceTemplateVersion: number | null
}

/**
 * The phases of several batches at once, ordered within each.
 *
 * A list that shows where every batch has got to needs every batch's plan,
 * and asking per row is how a page of twenty becomes twenty-one round trips.
 */
export const phaseRowsForBatches = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed([] as (PhaseRow & { batchId: string })[])
    : db
        .query((k) =>
          k
            .selectFrom('BatchPhase')
            .select([
              'id',
              'batchId',
              'ordinal',
              'phaseKey',
              'displayName',
              'description',
              'entryNote',
              'permissionProfile',
              'sourceTemplateId',
              'sourceTemplateVersion',
            ])
            .select([
              epoch('planned_entry_at').as('plannedEntryAt'),
              epoch('actual_entry_at').as('actualEntryAt'),
            ])
            .where('tenantId', '=', tenantId)
            .where('batchId', 'in', batchIds as string[])
            .orderBy('batchId')
            .orderBy('ordinal')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            (rows as unknown as Record<string, unknown>[]).map(
              (row) =>
                ({
                  ...row,
                  plannedEntryAt: msOf(row.plannedEntryAt),
                  actualEntryAt: msOf(row.actualEntryAt),
                }) as unknown as PhaseRow & { batchId: string },
            ),
          ),
        )

export const listPhaseRows = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchPhase')
        .select([
          'id',
          'ordinal',
          'phaseKey',
          'displayName',
          'description',
          'entryNote',
          'permissionProfile',
          'sourceTemplateId',
          'sourceTemplateVersion',
        ])
        .select([
          epoch('planned_entry_at').as('plannedEntryAt'),
          epoch('actual_entry_at').as('actualEntryAt'),
        ])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('ordinal')
        .execute(),
    )
    .pipe(
      Effect.map((found) =>
        (found as unknown as Record<string, unknown>[]).map(
          (row) =>
            ({
              ...row,
              plannedEntryAt: msOf(row.plannedEntryAt),
              actualEntryAt: msOf(row.actualEntryAt),
            }) as unknown as PhaseRow,
        ),
      ),
    )

export const insertPhase = (input: {
  tenantId: string
  batchId: string
  ordinal: number
  phaseKey: string
  displayName: string
  description: string
  entryNote: string
  permissionProfile: readonly string[]
  sourceTemplateId?: string
  sourceTemplateVersion?: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('BatchPhase')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          ordinal: input.ordinal,
          phaseKey: input.phaseKey,
          displayName: input.displayName,
          description: input.description,
          entryNote: input.entryNote,
          permissionProfile: jsonb(input.permissionProfile),
          ...(input.sourceTemplateId !== undefined
            ? {
                sourceTemplateId: input.sourceTemplateId,
                sourceTemplateVersion: input.sourceTemplateVersion,
              }
            : {}),
        } as never)
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.id))

export const updatePhaseFields = (
  tenantId: string,
  phaseId: string,
  fields: {
    displayName?: string
    phaseKey?: string
    description?: string
    entryNote?: string
    plannedEntryAt?: number | null
    permissionProfile?: readonly string[]
    ordinal?: number
  },
) =>
  db.query((k) =>
    k
      .updateTable('BatchPhase')
      .set({
        ...(fields.displayName !== undefined ? { displayName: fields.displayName } : {}),
        ...(fields.phaseKey !== undefined ? { phaseKey: fields.phaseKey } : {}),
        ...(fields.description !== undefined ? { description: fields.description } : {}),
        ...(fields.entryNote !== undefined ? { entryNote: fields.entryNote } : {}),
        ...(fields.plannedEntryAt !== undefined
          ? {
              plannedEntryAt:
                fields.plannedEntryAt === null ? null : instant(fields.plannedEntryAt),
            }
          : {}),
        ...(fields.permissionProfile !== undefined
          ? { permissionProfile: jsonb(fields.permissionProfile) }
          : {}),
        ...(fields.ordinal !== undefined ? { ordinal: fields.ordinal } : {}),
        updatedAt: sql`now()`,
      } as never)
      .where('tenantId', '=', tenantId)
      .where('id', '=', phaseId)
      .execute(),
  )

export const deletePhases = (tenantId: string, batchId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .deleteFrom('BatchPhase')
          .where('tenantId', '=', tenantId)
          .where('batchId', '=', batchId)
          .where('id', 'in', ids)
          .execute(),
      )

/**
 * Ratifies one boundary: the actual is written once and never overwritten,
 * so a concurrent ratification converges instead of rewriting history.
 * Returns whether this call was the one that wrote it.
 */
export const setPhaseActual = (tenantId: string, phaseId: string, actualMs: number) =>
  db
    .query((k) =>
      k
        .updateTable('BatchPhase')
        .set({ actualEntryAt: instant(actualMs), updatedAt: sql`now()` } as never)
        .where('tenantId', '=', tenantId)
        .where('id', '=', phaseId)
        .where('actualEntryAt', 'is', null)
        .returning('id')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertPhaseEvent = (input: {
  tenantId: string
  phaseId: string
  kind: string
  plannedAt?: number | null
  actualAt?: number
  processedAt?: number
  actorId?: string | null
  reason?: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('PhaseEvent')
      .values({
        tenantId: input.tenantId,
        phaseId: input.phaseId,
        kind: input.kind,
        plannedAt: input.plannedAt == null ? null : instant(input.plannedAt),
        actualAt: input.actualAt === undefined ? null : instant(input.actualAt),
        processedAt: input.processedAt === undefined ? null : instant(input.processedAt),
        actorId: input.actorId ?? null,
        reason: input.reason ?? null,
      } as never)
      .execute(),
  )

// --- who may work on this batch -------------------------------------------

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
          (row) => ({ ...row, acceptedAt: msOf(row.acceptedAt) }) as unknown as AccessSourceRow,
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

/** a draft's roster, likewise: it is derived from a definition that changed */
export const clearRoster = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .deleteFrom('BatchParticipant')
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
 * When this round was last closed, if it ever was.
 *
 * A reopened round keeps every stage it ran before, entry instants and all,
 * so "which stage is in effect" computed from the plan alone would answer
 * with the one it ended on - and that stage's profile would be live again
 * the moment somebody reopened the round for a date next week.
 */
export const lastArchivedAt = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchLifecycleEvent')
        .select([epoch('occurred_at').as('occurredAt')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('kind', '=', 'archived')
        .orderBy('occurredAt', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined ? null : msOf((row as unknown as Record<string, unknown>).occurredAt),
      ),
    )

/** when each of these rounds was last closed, for the ones that ever were */
export const lastArchivedFor = (tenantId: string, batchIds: readonly string[]) =>
  batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; occurredAt: number }[])
    : db
        .query((k) =>
          k
            .selectFrom('BatchLifecycleEvent')
            .select('batchId')
            .select([
              sql<number>`(extract(epoch from max(occurred_at)) * 1000)::float8`.as('occurredAt'),
            ])
            .where('tenantId', '=', tenantId)
            .where('kind', '=', 'archived')
            .where('batchId', 'in', batchIds as string[])
            .groupBy('batchId')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            (rows as unknown as Record<string, unknown>[]).map((row) => ({
              batchId: row.batchId as string,
              occurredAt: msOf(row.occurredAt),
            })),
          ),
        )

export const insertLifecycleEvent = (input: {
  tenantId: string
  batchId: string
  kind: 'archived' | 'reopened'
  occurredAt: number
  actorId?: string | null
  reason?: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('BatchLifecycleEvent')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        kind: input.kind,
        occurredAt: instant(input.occurredAt),
        actorId: input.actorId ?? null,
        reason: input.reason ?? null,
      } as never)
      .execute(),
  )

/** what has happened to a batch as a whole, oldest first */
export const lifecycleEvents = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchLifecycleEvent')
        .select(['kind', 'occurredAt', 'actorId', 'reason'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('occurredAt', 'asc')
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows) =>
          rows as unknown as {
            kind: string
            occurredAt: string
            actorId: string | null
            reason: string | null
          }[],
      ),
    )

/** a draft nobody ever started, removed with the rows that hang off it */
export const deleteBatchRow = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .deleteFrom('AssessmentBatch')
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )

/** every scope row of a batch's phases, for the plan read */
export const scopesForBatch = (tenantId: string, batchId: string) =>
  Effect.all({
    items: db
      .query((k) =>
        k
          .selectFrom('PhaseItemScope')
          .innerJoin('BatchPhase', (join) =>
            join
              .onRef('BatchPhase.id', '=', 'PhaseItemScope.phaseId')
              .onRef('BatchPhase.tenantId', '=', 'PhaseItemScope.tenantId'),
          )
          .select(['PhaseItemScope.phaseId', 'PhaseItemScope.itemId'])
          .where('PhaseItemScope.tenantId', '=', tenantId)
          .where('BatchPhase.batchId', '=', batchId)
          .orderBy('PhaseItemScope.itemId')
          .execute(),
      )
      .pipe(Effect.map((found) => found as { phaseId: string; itemId: string }[])),
    participants: db
      .query((k) =>
        k
          .selectFrom('PhaseParticipantScope')
          .innerJoin('BatchPhase', (join) =>
            join
              .onRef('BatchPhase.id', '=', 'PhaseParticipantScope.phaseId')
              .onRef('BatchPhase.tenantId', '=', 'PhaseParticipantScope.tenantId'),
          )
          .select(['PhaseParticipantScope.phaseId', 'PhaseParticipantScope.participantId'])
          .where('PhaseParticipantScope.tenantId', '=', tenantId)
          .where('BatchPhase.batchId', '=', batchId)
          .orderBy('PhaseParticipantScope.participantId')
          .execute(),
      )
      .pipe(Effect.map((found) => found as { phaseId: string; participantId: string }[])),
  })

/** idempotent replacement of one phase's two allowances */
export const replacePhaseScopes = (
  tenantId: string,
  phaseId: string,
  scopes: { items: readonly string[]; participants: readonly string[] },
) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      k
        .deleteFrom('PhaseItemScope')
        .where('tenantId', '=', tenantId)
        .where('phaseId', '=', phaseId)
        .execute(),
    )
    yield* db.query((k) =>
      k
        .deleteFrom('PhaseParticipantScope')
        .where('tenantId', '=', tenantId)
        .where('phaseId', '=', phaseId)
        .execute(),
    )
    if (scopes.items.length > 0) {
      yield* db.query((k) =>
        k
          .insertInto('PhaseItemScope')
          .values(scopes.items.map((itemId) => ({ tenantId, phaseId, itemId })))
          .execute(),
      )
    }
    if (scopes.participants.length > 0) {
      yield* db.query((k) =>
        k
          .insertInto('PhaseParticipantScope')
          .values(
            scopes.participants.map((participantId) => ({ tenantId, phaseId, participantId })),
          )
          .execute(),
      )
    }
  })

/** the items of a batch, for validating an item allowance */
export const batchItemIds = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((found) => new Set(found.map((row) => row.id))))

/** the participant rows of a batch, for validating a participant allowance */
export const batchParticipantIds = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((found) => new Set(found.map((row) => row.id))))

/** the two allowances of one phase, for the gate */
export const phaseScopes = (tenantId: string, phaseId: string) =>
  Effect.all({
    items: db
      .query((k) =>
        k
          .selectFrom('PhaseItemScope')
          .select('itemId')
          .where('tenantId', '=', tenantId)
          .where('phaseId', '=', phaseId)
          .execute(),
      )
      .pipe(Effect.map((found) => new Set(found.map((row) => row.itemId)))),
    participants: db
      .query((k) =>
        k
          .selectFrom('PhaseParticipantScope')
          .select('participantId')
          .where('tenantId', '=', tenantId)
          .where('phaseId', '=', phaseId)
          .execute(),
      )
      .pipe(Effect.map((found) => new Set(found.map((row) => row.participantId)))),
  })

// --- roster ---

/**
 * The roster, generated by one statement at activation: every enabled user
 * of an enrolled type standing under any of the batch's living scope nodes,
 * with the anchor path and the (nodeId, nodeTypeId) lineage frozen from the
 * live tree as of this transaction. EXISTS over the scope set: a nested
 * selection is refused at write, so subtrees are disjoint, and a dangling
 * scope row simply matches nothing.
 */
/**
 * The people one import would add: everybody under these units with one of
 * these types, minus whoever is already taking part.
 *
 * Run twice - once to count for the confirmation, once to insert - and the
 * second run is the one that decides, so a person who arrives between the
 * two is simply not in this import.
 */
export const importCandidates = (
  tenantId: string,
  batchId: string,
  nodeIds: readonly string[],
  userTypeIds: readonly string[],
  held: AuthorizationScope,
) =>
  db
    .query((k) =>
      k
        .selectFrom('User as u')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
        )
        .select(['u.id as id', 'u.primaryOrgNodeId as nodeId'])
        .where('u.tenantId', '=', tenantId)
        .where('u.enabled', '=', true)
        .where('u.deletedAt', 'is', null)
        .where((eb) => eb('u.userTypeId', '=', eb.fn.any(uuids(userTypeIds))))
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('OrgNode as scope')
              .select('scope.id')
              .whereRef('scope.tenantId', '=', 'u.tenantId')
              .where('scope.id', '=', eb.fn.any(uuids(nodeIds)))
              // ltree containment, PostgreSQL's own operator
              .where((q) => sql<boolean>`${q.ref('n.path')} <@ ${q.ref('scope.path')}`),
          ),
        )
        // and inside the caller's own reach, not merely under a node they
        // may act at: authority at a college held with self coverage does
        // not reach the classes beneath it, and asking for the college
        // would otherwise have swept them all in
        .where((eb) =>
          scopeCoverage(held, {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          }),
        )
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('BatchParticipant as bp')
                .select('bp.id')
                .whereRef('bp.tenantId', '=', 'u.tenantId')
                .where('bp.batchId', '=', batchId)
                .whereRef('bp.userId', '=', 'u.id')
                .where('bp.status', '=', 'active'),
            ),
          ),
        )
        .orderBy('u.displayName')
        .orderBy('u.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => rows.map((row) => ({ userId: row.id, nodeId: row.nodeId as string }))),
    )

export interface CandidateFilter {
  readonly q?: string
  readonly orgNodeId?: string
  readonly orgScope?: 'self' | 'subtree'
  readonly userTypeId?: string
}

/**
 * People a roster administrator could add, as the add dialog pages them.
 *
 * The same population the write admits: enabled people standing somewhere
 * the reader's own management covers (`admit` asks `canAt` of each), so the
 * list offers nobody the write would refuse for being out of reach. Whether
 * they are on this roster already rides along, for the picker to say so.
 */
const candidatesQuery = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  filter: CandidateFilter,
) => {
  let query = k
    .selectFrom('User as u')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
    )
    .leftJoin('UserType as ut', (join) =>
      join.onRef('ut.tenantId', '=', 'u.tenantId').onRef('ut.id', '=', 'u.userTypeId'),
    )
    .leftJoin('BatchParticipant as bp', (join) =>
      join
        .onRef('bp.tenantId', '=', 'u.tenantId')
        .onRef('bp.userId', '=', 'u.id')
        .on('bp.batchId', '=', batchId),
    )
    .where('u.tenantId', '=', tenantId)
    .where('u.enabled', '=', true)
    .where('u.deletedAt', 'is', null)
    .where((eb) =>
      scopeCoverage(held, {
        id: eb.ref('n.id'),
        tenantId: eb.ref('n.tenantId'),
        path: eb.ref('n.path'),
      }),
    )
  const needle = filter.q?.trim() ?? ''
  if (needle !== '') {
    query = query.where((eb) =>
      eb.or([
        eb('u.displayName', 'ilike', likeContains(needle)),
        eb('u.businessNo', 'ilike', likeContains(needle)),
      ]),
    )
  }
  if (filter.userTypeId !== undefined) query = query.where('u.userTypeId', '=', filter.userTypeId)
  const at = filter.orgNodeId
  if (at !== undefined) {
    query =
      filter.orgScope === 'self'
        ? query.where('n.id', '=', at)
        : query.where((eb) =>
            eb.exists(
              eb
                .selectFrom('OrgNode as scope')
                .select(eb.lit(1).as('one'))
                .whereRef('scope.tenantId', '=', 'n.tenantId')
                .where('scope.id', '=', at)
                .where(sql<boolean>`n.path <@ scope.path`),
            ),
          )
  }
  return query
}

export const participantCandidatesPage = (
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  filter: CandidateFilter,
  window: { offset: number; limit: number },
) =>
  db.query((k) =>
    candidatesQuery(k, tenantId, batchId, held, filter)
      .select([
        'u.id as userId',
        'u.displayName',
        'u.businessNo',
        'ut.name as userTypeName',
        'n.id as orgNodeId',
        'bp.status as roster',
      ])
      .orderBy('u.displayName')
      .orderBy('u.id')
      .offset(window.offset)
      .limit(window.limit)
      .execute(),
  )

export const participantCandidatesTotal = (
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  filter: CandidateFilter,
) =>
  db
    .query((k) =>
      candidatesQuery(k, tenantId, batchId, held, filter)
        .select((eb) => eb.fn.countAll<string>().as('total'))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => Number(row?.total ?? 0)))

/**
 * Adding people to a roster, by name of the people themselves.
 *
 * One insertion path for both ways in: importing from the organization
 * resolves its units to people first, so nothing here knows what a unit is.
 * Each row freezes where its person stood and what they were when they were
 * added - the round is answerable for the people it admitted, not for who
 * they became afterwards.
 */
/**
 * Admitting people to a roster, at the positions they were authorized at.
 *
 * The node is part of the statement, not only of the check before it: a
 * person who moves between the two would otherwise be admitted at wherever
 * they had moved to, on the strength of a check made about where they were.
 * A row that no longer matches is simply not written, and the caller sees it
 * in the count.
 */
export const insertParticipants = (
  tenantId: string,
  batchId: string,
  admitting: readonly { userId: string; nodeId: string }[],
  actorId: string | null,
) =>
  db
    .query((k) =>
      sql<{ id: string; inserted: boolean }>`
        insert into batch_participants
          (tenant_id, batch_id, user_id, assessment_anchor_node_id, anchor_path,
           anchor_lineage, user_type_id, included_by)
        select
          u.tenant_id, ${batchId}::uuid, u.id, u.primary_org_node_id, n.path,
          (select jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                            order by a.depth desc)
             from org_nodes a
            where a.tenant_id = u.tenant_id and a.path @> n.path),
          u.user_type_id, ${actorId}::uuid
        from users u
        join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
        join unnest(${admitting.map((row) => row.userId)}::uuid[],
                    ${admitting.map((row) => row.nodeId)}::uuid[])
             as wanted(user_id, node_id)
          on wanted.user_id = u.id and wanted.node_id = u.primary_org_node_id
        where u.tenant_id = ${tenantId}::uuid
          and u.enabled
          and u.deleted_at is null
        -- Somebody taken off the list keeps their row: the round is answerable
        -- for having admitted them, and everything they did hangs off it. So
        -- adding them again restores that row rather than inserting a second
        -- one, which the uniqueness rule would refuse outright - the reason
        -- re-adding an excluded person used to fail instead of working.
        on conflict (tenant_id, batch_id, user_id) do update
           set status = 'active',
               included_at = now(),
               included_by = excluded.included_by,
               excluded_at = null,
               excluded_by = null,
               exclusion_reason = null,
               -- re-admission is an admission: where they stand now is what
               -- this round is answerable for from here
               assessment_anchor_node_id = excluded.assessment_anchor_node_id,
               anchor_path = excluded.anchor_path,
               anchor_lineage = excluded.anchor_lineage,
               user_type_id = excluded.user_type_id,
               updated_at = now()
         where batch_participants.status <> 'active'
        -- xmax is zero on a row this statement inserted: it is the only way
        -- an upsert can say which half of itself happened, and the roster's
        -- history needs "joined" and "came back" told apart
        returning id, (xmax = 0) as inserted
      `.execute(k),
    )
    .pipe(
      Effect.map((result) =>
        result.rows.map((row) => ({ id: row.id, inserted: row.inserted === true })),
      ),
    )

/** what somebody once imported, and on what grounds; history, never a rule */
export const insertRosterImport = (input: {
  tenantId: string
  batchId: string
  orgNodeIds: readonly string[]
  userTypeIds: readonly string[]
  importedCount: number
  actorId: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('RosterImport')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        // cast explicitly: without it the driver sends the text and postgres
        // stores a json string rather than the json array it spells
        orgNodeIds: sql`${JSON.stringify(input.orgNodeIds)}::jsonb`,
        userTypeIds: sql`${JSON.stringify(input.userTypeIds)}::jsonb`,
        importedCount: input.importedCount,
        actorId: input.actorId,
      } as never)
      .execute(),
  )

export const rosterImports = (
  tenantId: string,
  batchId: string,
  page: { after?: readonly [string, string]; limit: number },
) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('RosterImport')
        .select(['id', 'orgNodeIds', 'userTypeIds', 'importedCount', 'actorId'])
        .select([epoch('occurred_at').as('occurredAt')])
        // the instant as stored, for a cursor that cannot round a row away
        .select([sql<string>`occurred_at::text`.as('cursorAt')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
      if (page.after !== undefined) {
        query = query.where(
          sql<boolean>`(occurred_at, id) < (${page.after[0]}::timestamptz, ${page.after[1]}::uuid)`,
        )
      }
      return query.orderBy('occurredAt', 'desc').orderBy('id', 'desc').limit(page.limit).execute()
    })
    .pipe(
      Effect.map(
        (found) =>
          found as unknown as {
            id: string
            orgNodeIds: readonly string[]
            userTypeIds: readonly string[]
            importedCount: number
            actorId: string | null
            occurredAt: number
            cursorAt: string
          }[],
      ),
    )

/**
 * The units a batch can be staffed at: where its people stand, and every
 * unit above them, narrowed to what this caller may manage.
 *
 * The anchors alone would be wrong. A round whose people sit in three classes
 * would need the same reviewer appointed three times, and a college-level one
 * could not be appointed at all - while the college plainly covers everybody
 * in it. Going up is safe because the assignment this feeds is confined to
 * the batch: authority given at the college reaches nothing outside the round.
 */
export const batchUnits = (tenantId: string, batchId: string, held: AuthorizationScope) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode as unit')
        .select([
          'unit.id',
          'unit.name',
          'unit.depth',
          'unit.parentId',
          'unit.orgTypeId',
          'unit.sortOrder',
        ])
        .distinct()
        .where('unit.tenantId', '=', tenantId)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('BatchParticipant as bp')
              .innerJoin('OrgNode as anchor', (join) =>
                join
                  .onRef('anchor.tenantId', '=', 'bp.tenantId')
                  .onRef('anchor.id', '=', 'bp.assessmentAnchorNodeId'),
              )
              .select(sql<number>`1`.as('one'))
              .whereRef('bp.tenantId', '=', 'unit.tenantId')
              .where('bp.batchId', '=', batchId)
              .where('bp.status', '=', 'active')
              .where(sql<boolean>`unit.path @> anchor.path`),
          ),
        )
        .where((eb) =>
          scopeCoverage(held, {
            id: eb.ref('unit.id'),
            tenantId: eb.ref('unit.tenantId'),
            path: eb.ref('unit.path'),
          }),
        )
        .orderBy('unit.depth')
        .orderBy('unit.name')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const within = new Set(rows.map((row) => row.id))
        return rows.map((row) => ({
          id: row.id,
          name: row.name,
          sortOrder: row.sortOrder,
          // a parent outside this set is not named: the tree a reader is shown
          // starts where the batch, and their own authority, does
          parentId: within.has(row.parentId as string) ? (row.parentId as string) : null,
          // what kind of unit it is, so a picker fed these can label and
          // filter by kind the way it does with the whole tree
          orgTypeId: row.orgTypeId,
        }))
      }),
    )

/** the names of these units, leaving out the ones this reader cannot reach */
export const reachableNodeNames = (
  tenantId: string,
  nodeIds: readonly string[],
  held: AuthorizationScope,
) =>
  nodeIds.length === 0
    ? Effect.succeed(new Map<string, string>())
    : db
        .query((k) =>
          k
            .selectFrom('OrgNode')
            .select(['id', 'name'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', nodeIds as string[])
            .where((eb) =>
              scopeCoverage(held, {
                id: eb.ref('OrgNode.id'),
                tenantId: eb.ref('OrgNode.tenantId'),
                path: eb.ref('OrgNode.path'),
              }),
            )
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

export const oneOrgNode = (tenantId: string, nodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select(['id', 'path'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', nodeId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

// --- templates ---

export interface TemplateRow {
  id: string
  name: string
  kind: string
  version: number
  phases: readonly Record<string, unknown>[]
}

const templateColumns = ['id', 'name', 'kind', 'version', 'phases'] as const

export const oneTemplate = (tenantId: string, templateId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('PhaseTemplate')
        .select(templateColumns)
        .where('tenantId', '=', tenantId)
        .where('id', '=', templateId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export const listTemplatesPage = (
  tenantId: string,
  filter: { kind?: string; after?: { name: string; id: string }; limit: number },
) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('PhaseTemplate')
        .select(templateColumns)
        .where('tenantId', '=', tenantId)
      if (filter.kind !== undefined) {
        query = query.where('kind', '=', filter.kind)
      }
      if (filter.after !== undefined) {
        query = query.where(
          sql<boolean>`(phase_templates.name, phase_templates.id) > (${filter.after.name}, ${filter.after.id}::uuid)`,
        )
      }
      return query.orderBy('name').orderBy('id').limit(filter.limit).execute()
    })
    .pipe(Effect.map((found) => found as unknown as TemplateRow[]))

export const insertTemplate = (input: {
  tenantId: string
  name: string
  kind: string
  phases: readonly unknown[]
}) =>
  db
    .query((k) =>
      k
        .insertInto('PhaseTemplate')
        .values({
          tenantId: input.tenantId,
          name: input.name,
          kind: input.kind,
          phases: jsonb(input.phases),
        } as never)
        .returning(templateColumns)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row))

export const updateTemplateRow = (
  tenantId: string,
  templateId: string,
  fields: { name?: string; phases?: readonly unknown[] },
) =>
  db
    .query((k) =>
      k
        .updateTable('PhaseTemplate')
        .set({
          ...(fields.name !== undefined ? { name: fields.name } : {}),
          ...(fields.phases !== undefined
            ? { phases: jsonb(fields.phases), version: sql`version + 1` }
            : {}),
          updatedAt: sql`now()`,
        } as never)
        .where('tenantId', '=', tenantId)
        .where('id', '=', templateId)
        .returning(templateColumns)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export const deleteTemplateRow = (tenantId: string, templateId: string) =>
  db
    .query((k) =>
      k
        .deleteFrom('PhaseTemplate')
        .where('tenantId', '=', tenantId)
        .where('id', '=', templateId)
        .returning('id')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Every batch that may have a boundary the clock has crossed, across tenants.
 *
 * The scheduler acts as the system rather than for a principal, so this one
 * query is deliberately not tenant-scoped. It is a candidate query and may
 * over-approximate: the engine decides inside each batch's transaction what
 * actually crosses. It may never under-approximate, which is why the
 * predicate is the weakest one a crossing implies - an unentered scheduled
 * phase whose planned instant has passed. The armed-prefix rule (a manual
 * boundary ahead of it) is the engine's to apply, not this statement's.
 */
export const batchesWithDueBoundaries = (now: number, limit: number) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select(['AssessmentBatch.tenantId', 'AssessmentBatch.id'])
        .where('AssessmentBatch.status', '=', 'active')
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('BatchPhase as due')
              .select('due.id')
              .whereRef('due.tenantId', '=', 'AssessmentBatch.tenantId')
              .whereRef('due.batchId', '=', 'AssessmentBatch.id')
              .where('due.actualEntryAt', 'is', null)
              .where('due.plannedEntryAt', 'is not', null)
              .where('due.plannedEntryAt', '<=', instant(now)),
          ),
        )
        .orderBy('AssessmentBatch.id')
        .limit(limit)
        .execute(),
    )
    .pipe(Effect.map((found) => found as { tenantId: string; id: string }[]))

/**
 * The next instant the diary commits any active batch to, or null.
 *
 * The deadline the phase scheduler sleeps towards. Same posture as the
 * candidate query above: system-wide, and allowed to over-approximate -
 * an instant the engine will refuse to ratify only costs a wasted wake-up,
 * and the fallback cadence bounds what an under-approximation could ever
 * cost. No lower bound on the instant on purpose: one already in the past
 * right after a sweep means the engine left it (an armed manual boundary
 * ahead of it, or more due batches than one sweep takes), and the caller
 * decides how soon to look again.
 */
export const nextDueBoundaryAt = db
  .query((k) =>
    k
      .selectFrom('BatchPhase')
      .innerJoin('AssessmentBatch', (join) =>
        join
          .onRef('AssessmentBatch.tenantId', '=', 'BatchPhase.tenantId')
          .onRef('AssessmentBatch.id', '=', 'BatchPhase.batchId'),
      )
      .select(
        sql<number | null>`(extract(epoch from min(planned_entry_at)) * 1000)::float8`.as('at'),
      )
      .where('AssessmentBatch.status', '=', 'active')
      .where('BatchPhase.actualEntryAt', 'is', null)
      .where('BatchPhase.plannedEntryAt', 'is not', null)
      .executeTakeFirst(),
  )
  .pipe(Effect.map((row) => msOf(row?.at ?? null)))

// --- roster management ---
//
// The roster is the batch's population and its only truth (§32.45): drawn
// once when the round is created, and changed afterwards only by somebody
// deciding to. It does not follow the live tree. Where somebody now stands
// elsewhere, that is derived on read and offered as a difference; only an
// explicit decision - sync to it, or keep the round's - rewrites or settles
// the frozen placement (§32.86).

export interface ParticipantRow {
  id: string
  userId: string
  displayName: string
  businessNo: string | null
  userTypeId: string
  anchorNodeId: string
  anchorPath: string
  anchorLineage: readonly { nodeId: string; nodeTypeId: string }[]
  status: string
  includedAt: number
  excludedAt: number | null
  /** whether the organization has them where the round does; see placementStanding */
  placement: PlacementStanding
}

const participantSelection = (k: Parameters<Parameters<typeof db.query>[0]>[0]) =>
  k
    .selectFrom('BatchParticipant')
    .innerJoin('User as u', (join) =>
      join
        .onRef('u.id', '=', 'BatchParticipant.userId')
        .onRef('u.tenantId', '=', 'BatchParticipant.tenantId'),
    )
    .select([
      'BatchParticipant.id',
      'BatchParticipant.userId',
      'BatchParticipant.userTypeId',
      'BatchParticipant.anchorLineage',
      'BatchParticipant.status',
      'u.displayName',
      'u.businessNo',
    ])
    .select([
      sql<string>`batch_participants.assessment_anchor_node_id`.as('anchorNodeId'),
      sql<string>`batch_participants.anchor_path::text`.as('anchorPath'),
      epoch('batch_participants.included_at').as('includedAt'),
      epoch('batch_participants.excluded_at').as('excludedAt'),
      // only a member's placement is anybody's question
      sql<PlacementStanding>`case when batch_participants.status = 'active'
        then ${placementStanding('batch_participants')} else 'current' end`.as('placement'),
    ])

// --- placement reconciliation ---
//
// A placement is compared as one line of text, built the same way from a
// frozen row and from where the person stands now: the unit, its path, each
// level from the unit up to the root with its type, and the kind of person.
// Names are left out on purpose - a class renamed has not moved anybody -
// and the path and lineage are in, because a class moved whole to another
// college keeps its id and still changes whose it is. Both sides are built
// in sql so the list, a row's mark and the write that settles it all ask the
// same question.

/** where the round has a participant, as a line of text */
const frozenPlacement = (participant: string) => sql<string>`(
  ${sql.ref(`${participant}.assessment_anchor_node_id`)}::text || '|'
  || ${sql.ref(`${participant}.anchor_path`)}::text || '|'
  || coalesce((
       select string_agg((step.value->>'nodeId') || ':' || coalesce(step.value->>'nodeTypeId', ''),
                         ',' order by step.at)
         from jsonb_array_elements(${sql.ref(`${participant}.anchor_lineage`)})
              with ordinality as step(value, at)
     ), '')
  || '|' || ${sql.ref(`${participant}.user_type_id`)}::text
)`

/** where the organization has a person now, as the same line of text */
const livePlacement = (user: string, node: string) => sql<string>`(
  ${sql.ref(`${node}.id`)}::text || '|'
  || ${sql.ref(`${node}.path`)}::text || '|'
  || coalesce((
       select string_agg(a.id::text || ':' || coalesce(a.org_type_id::text, ''),
                         ',' order by a.depth desc)
         from org_nodes a
        where a.tenant_id = ${sql.ref(`${node}.tenant_id`)} and a.path @> ${sql.ref(`${node}.path`)}
     ), '')
  || '|' || ${sql.ref(`${user}.user_type_id`)}::text
)`

const fingerprintOf = (text: RawBuilder<string>) =>
  sql<string>`encode(sha256(convert_to(${text}, 'UTF8')), 'hex')`

/**
 * Whether the organization still has a member where the round does.
 *
 * `current` when it does, or when the difference is one somebody already
 * decided about; `changed` when it has them somewhere nobody has looked at
 * yet; `unavailable` when it has them nowhere - deleted, disabled, or
 * standing in no unit - and there is nothing to sync to.
 */
export type PlacementStanding = 'current' | 'changed' | 'unavailable'

export const placementStanding = (participant: string) => sql<PlacementStanding>`coalesce((
  select case
           when live.fingerprint = ${fingerprintOf(frozenPlacement(participant))} then 'current'
           when live.fingerprint = ${sql.ref(`${participant}.reconciled_org_state_hash`)} then 'current'
           else 'changed'
         end
    from (
      select ${fingerprintOf(livePlacement('lu', 'ln'))} as fingerprint
        from users lu
        join org_nodes ln on ln.tenant_id = lu.tenant_id and ln.id = lu.primary_org_node_id
       where lu.tenant_id = ${sql.ref(`${participant}.tenant_id`)}
         and lu.id = ${sql.ref(`${participant}.user_id`)}
         and lu.deleted_at is null
         and lu.enabled
    ) live
), 'unavailable')`

/** one level of a placement's lineage, from the unit up */
export interface PlacementStep {
  readonly nodeId: string
  readonly nodeTypeId: string | null
}

/** a placement as the round froze it or as the organization has it */
export interface PlacementSnapshot {
  readonly nodeId: string
  readonly path: string
  readonly lineage: readonly PlacementStep[]
  readonly userTypeId: string
}

export interface PlacementRow {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly frozen: PlacementSnapshot
  /** why there is no placement to sync to, when there is none */
  readonly unavailable: 'gone' | 'disabled' | 'unplaced' | null
  readonly live: PlacementSnapshot | null
  readonly liveFingerprint: string | null
  readonly frozenFingerprint: string
  readonly reconciledFingerprint: string | null
}

const stepsOf = (value: unknown): PlacementStep[] =>
  ((value ?? []) as Record<string, unknown>[]).map((step) => ({
    nodeId: String(step.nodeId),
    nodeTypeId: step.nodeTypeId == null ? null : String(step.nodeTypeId),
  }))

/**
 * The members of a round with where it has them and where the organization
 * has them, either every member whose placement needs a decision or the
 * members named.
 *
 * Named members come back whatever their standing: a decision is checked
 * against what holds when it is made, not against the list it was made from.
 */
export const participantPlacements = (
  tenantId: string,
  batchId: string,
  only?: readonly string[],
) =>
  db
    .query((k) => {
      const placements = k
        .selectFrom('BatchParticipant as p')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.userId'),
        )
        .leftJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
        )
        .select((eb) => [
          'p.id as participantId',
          // Aliased one by one, and never with a BatchParticipant property's
          // name: the entity naming reads this derived table as that entity,
          // so an outer reference spelled like one of its properties is
          // rewritten to the column's snake_case name (docs/notes/kysely.md)
          'p.userId as userId',
          'u.displayName as displayName',
          'u.businessNo as businessNo',
          'p.assessmentAnchorNodeId as frozenNodeId',
          eb.cast<string>('p.anchorPath', 'text').as('frozenPath'),
          'p.anchorLineage as frozenLineage',
          'p.userTypeId as frozenTypeId',
          eb
            .case()
            .when('u.deletedAt', 'is not', null)
            .then('gone' as const)
            .when('u.enabled', '=', false)
            .then('disabled' as const)
            .when('n.id', 'is', null)
            .then('unplaced' as const)
            .end()
            .as('unavailable'),
          'n.id as liveNodeId',
          eb.cast<string | null>('n.path', 'text').as('livePath'),
          'u.userTypeId as liveTypeId',
          // the unit's ancestry from the unit up, as the organization has it
          // now; ltree containment and jsonb assembly are PostgreSQL's own
          sql<unknown>`(select jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                                order by a.depth desc)
                 from org_nodes a
                where ${eb.ref('n.id')} is not null and a.tenant_id = ${eb.ref('n.tenantId')}
                  and a.path @> ${eb.ref('n.path')})`.as('liveLineage'),
          eb
            .case()
            .when('n.id', 'is', null)
            .then(eb.val<string | null>(null))
            .else(fingerprintOf(livePlacement('u', 'n')))
            .end()
            .as('liveFingerprint'),
          fingerprintOf(frozenPlacement('p')).as('frozenFingerprint'),
          'p.reconciledOrgStateHash as reconciledHash',
        ])
        .where('p.tenantId', '=', tenantId)
        .where('p.batchId', '=', batchId)
        .where('p.status', '=', 'active')
        .$if(only !== undefined, (q) => q.where('p.id', 'in', [...(only ?? [])]))
      return (
        k
          .selectFrom(placements.as('placements'))
          .selectAll()
          // the members whose placement needs a decision, unless named
          .$if(only === undefined, (q) =>
            q.where((eb) =>
              eb.or([
                eb('unavailable', 'is not', null),
                eb.and([
                  eb('liveFingerprint', '<>', eb.ref('frozenFingerprint')),
                  eb('liveFingerprint', 'is distinct from', eb.ref('reconciledHash')),
                ]),
              ]),
            ),
          )
          .orderBy('businessNo', (order) => order.asc().nullsLast())
          .orderBy('displayName')
          .orderBy('participantId')
          .execute()
      )
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row): PlacementRow => ({
          participantId: row.participantId,
          userId: row.userId,
          displayName: row.displayName,
          businessNo: row.businessNo ?? null,
          frozen: {
            nodeId: row.frozenNodeId,
            path: row.frozenPath,
            lineage: stepsOf(row.frozenLineage),
            userTypeId: row.frozenTypeId,
          },
          unavailable: row.unavailable ?? null,
          // a live person always has a unit, its path and a type (users'
          // check constraint); only a deleted one detaches them, and that one
          // is unavailable above
          live:
            row.unavailable != null ||
            row.liveNodeId == null ||
            row.livePath == null ||
            row.liveTypeId == null
              ? null
              : {
                  nodeId: row.liveNodeId,
                  path: row.livePath,
                  lineage: stepsOf(row.liveLineage),
                  userTypeId: row.liveTypeId,
                },
          liveFingerprint: row.liveFingerprint ?? null,
          frozenFingerprint: row.frozenFingerprint,
          reconciledFingerprint: row.reconciledHash ?? null,
        })),
      ),
    )

/**
 * Takes the organization's placement of one member, if it is still the one
 * that was looked at.
 *
 * The fingerprint is part of the statement: somebody moved again between
 * the preview and the press is not written to, and the caller sees no row.
 */
export const syncParticipantPlacement = (
  tenantId: string,
  batchId: string,
  participantId: string,
  observed: string,
) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        update batch_participants p
           set assessment_anchor_node_id = n.id,
               anchor_path = n.path,
               anchor_lineage = (
                 select jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                                  order by a.depth desc)
                   from org_nodes a
                  where a.tenant_id = n.tenant_id and a.path @> n.path),
               user_type_id = u.user_type_id,
               reconciled_org_state_hash = ${observed},
               updated_at = now()
          from users u
          join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
         where p.tenant_id = ${tenantId}::uuid
           and p.batch_id = ${batchId}::uuid
           and p.id = ${participantId}::uuid
           and p.status = 'active'
           and u.tenant_id = p.tenant_id
           and u.id = p.user_id
           and u.deleted_at is null
           and u.enabled
           and ${fingerprintOf(livePlacement('u', 'n'))} = ${observed}
        returning p.id
      `.execute(k),
    )
    .pipe(Effect.map((result) => result.rows.length > 0))

/**
 * Keeps the round's placement of one member while recording that the
 * organization's current one was looked at, if it is still that one.
 */
export const keepParticipantPlacement = (
  tenantId: string,
  batchId: string,
  participantId: string,
  observed: string,
) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        update batch_participants p
           set reconciled_org_state_hash = ${observed},
               updated_at = now()
          from users u
          join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
         where p.tenant_id = ${tenantId}::uuid
           and p.batch_id = ${batchId}::uuid
           and p.id = ${participantId}::uuid
           and p.status = 'active'
           and u.tenant_id = p.tenant_id
           and u.id = p.user_id
           and u.deleted_at is null
           and u.enabled
           and ${fingerprintOf(livePlacement('u', 'n'))} = ${observed}
        returning p.id
      `.execute(k),
    )
    .pipe(Effect.map((result) => result.rows.length > 0))

/** the names of these kinds of person */
export const userTypeNames = (tenantId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, string>())
    : db
        .query((k) =>
          k
            .selectFrom('UserType')
            .select(['id', 'name'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', ids as string[])
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.name]))))

const toParticipantRow = (row: Record<string, unknown>): ParticipantRow =>
  ({
    ...row,
    includedAt: msOf(row.includedAt),
    excludedAt: msOf(row.excludedAt),
  }) as ParticipantRow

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

/**
 * The organization as this round froze it.
 *
 * Not the organization as it stands today. A round admitted its people from
 * somewhere, and each participant carries that somewhere as a frozen lineage
 * from their anchor up to the root; the units here are exactly the ones
 * appearing in those lineages, so a unit since emptied, moved or split still
 * names the population it named on the day.
 *
 * What is NOT frozen is the wording: names come from the live `org_nodes`,
 * so renaming a department does not leave a screen full of last year's
 * titles. Membership is read from the lineage, the label from the node - the
 * split §32.78 draws.
 *
 * `reach` narrows it the way the participant list is narrowed: a recorder
 * sees the units their own authority covers and no others, decided in sql
 * rather than after the fact.
 *
 * One `sql` fragment rather than the builder: walking a frozen jsonb lineage
 * is a postgres expression the query builder has no vocabulary for, and the
 * insert that writes these lineages is written the same way.
 */
/**
 * Who one administrative act would reach, worked out once.
 *
 * Both ways of choosing land here, and both are answered from this round's
 * own roster rather than from the directory: by name, the ids ARE
 * participants of this round, so somebody outside it cannot be named at all;
 * by unit, membership is read from the frozen anchor,
 * so the answer is whom this round admitted from there and not who stands
 * there today (§32.78).
 *
 * `active` only, and never wider than the caller's own reach - both decided
 * in sql, because a set filtered after the fact has already counted other
 * people's participants.
 *
 * Ordered by id so the set has one spelling: what the caller confirms is
 * checked against a hash of it, and an unordered answer would hash
 * differently each time it was read.
 */
export const resolveRecordTargets = (
  tenantId: string,
  batchId: string,
  target:
    | { kind: 'people'; participantIds: readonly string[] }
    | {
        kind: 'organization'
        orgNodeIds: readonly string[]
        userTypeIds: readonly string[]
      },
  reach: { userId: string; permissionCode: string } | null,
  limit: number,
) =>
  db.query((k) => {
    let query = participantSelection(k)
      .where('BatchParticipant.tenantId', '=', tenantId)
      .where('BatchParticipant.batchId', '=', batchId)
      .where('BatchParticipant.status', '=', 'active')
    if (target.kind === 'people') {
      query = query.where(
        sql<boolean>`batch_participants.id = any(${target.participantIds as string[]}::uuid[])`,
      )
    } else {
      query = query.where(
        // The frozen lineage, which is this round's own account of where it
        // drew somebody from - the same judgement the unit picker beside it
        // makes. Comparing the frozen anchor PATH against a live node's path
        // instead put the two halves in different coordinate systems: move a
        // unit in the organization after the roster froze and the act reached
        // nobody under it, or reached people the round never drew from there.
        sql<boolean>`exists (
          select 1 from jsonb_array_elements(batch_participants.anchor_lineage) as step
           where (step.value ->> 'nodeId')::uuid = any(${target.orgNodeIds as string[]}::uuid[])
        )`,
      )
      if (target.userTypeIds.length > 0) {
        const userTypeIds = target.userTypeIds
        query = query.where((eb) =>
          eb('BatchParticipant.userTypeId', '=', eb.fn.any(uuids(userTypeIds))),
        )
      }
    }
    if (reach !== null) {
      query = query.where((eb) =>
        staffReachOver({
          tenantId,
          batchId,
          userId: reach.userId,
          permissionCode: reach.permissionCode,
          anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
          anchorPath: eb.ref('BatchParticipant.anchorPath'),
        }),
      )
    }
    return query.orderBy('BatchParticipant.id').limit(limit).execute()
  })

/** which members a roster's units and kinds are read off: those on it now, those taken off, or both */
export type RosterMembers = 'active' | 'excluded' | 'all'

export const listRosterUnits = (
  tenantId: string,
  batchId: string,
  filter: {
    reach?: { userId: string; permissionCode: string | readonly string[] }
    userTypeId?: string
    /** on the roster now when absent: the record page acts only on those */
    status?: RosterMembers
  },
) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .select((eb) => [
        eb.cast<string>('n.id', 'text').as('id'),
        'n.name as name',
        eb.cast<string | null>('n.parentId', 'text').as('parentId'),
        eb.cast<string>('n.orgTypeId', 'text').as('orgTypeId'),
        'n.sortOrder',
      ])
      .where('n.tenantId', '=', tenantId)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('BatchParticipant as bp')
            .select('bp.id')
            .whereRef('bp.tenantId', '=', 'n.tenantId')
            .where('bp.batchId', '=', batchId)
            .$if((filter.status ?? 'active') !== 'all', (q) =>
              q.where('bp.status', '=', filter.status ?? 'active'),
            )
            // the unit is somewhere in the member's frozen lineage; walking
            // jsonb is PostgreSQL's own
            .where(
              (q) => sql<boolean>`exists (
                select 1 from jsonb_array_elements(${q.ref('bp.anchorLineage')}) as step
                 where (step.value ->> 'nodeId')::uuid = ${q.ref('n.id')})`,
            )
            .$if(filter.userTypeId !== undefined && filter.userTypeId !== '', (q) =>
              q.where('bp.userTypeId', '=', filter.userTypeId!),
            )
            .$if(filter.reach !== undefined, (q) =>
              q.where((row) =>
                staffReachOver({
                  tenantId,
                  batchId,
                  userId: filter.reach!.userId,
                  permissionCode: filter.reach!.permissionCode,
                  anchorNodeId: row.ref('bp.assessmentAnchorNodeId'),
                  anchorPath: row.ref('bp.anchorPath'),
                }),
              ),
            ),
        ),
      )
      .orderBy('n.path')
      .execute(),
  )

/**
 * The kinds of people on a roster, as it froze them, over the same members
 * its units are read from: a unit picker beside them narrows by kind without
 * the directory's own list of kinds, which a recorder may not read.
 */
export const listRosterUserTypes = (
  tenantId: string,
  batchId: string,
  filter: {
    reach?: { userId: string; permissionCode: string | readonly string[] }
    status?: RosterMembers
  },
) =>
  db.query((k) => {
    let query = k
      .selectFrom('BatchParticipant as bp')
      .innerJoin('UserType as ut', (join) =>
        join.onRef('ut.tenantId', '=', 'bp.tenantId').onRef('ut.id', '=', 'bp.userTypeId'),
      )
      .select(['ut.id', 'ut.name'])
      .distinct()
      .where('bp.tenantId', '=', tenantId)
      .where('bp.batchId', '=', batchId)
    const status = filter.status ?? 'active'
    if (status !== 'all') query = query.where('bp.status', '=', status)
    if (filter.reach !== undefined) {
      const reach = filter.reach
      query = query.where((eb) =>
        staffReachOver({
          tenantId,
          batchId,
          userId: reach.userId,
          permissionCode: reach.permissionCode,
          anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('bp.anchorPath'),
        }),
      )
    }
    return query.orderBy('ut.name').orderBy('ut.id').execute()
  })

export const listParticipantsPage = (
  tenantId: string,
  batchId: string,
  filter: {
    status?: string
    /**
     * A name or a business number, matched here rather than after the page.
     *
     * A roster is walked by cursor, so a page filtered in the browser is a
     * page of fifty that shows three - and the next press asks for the fifty
     * after those fifty, not after the three. The needle has to reach the
     * where clause or the walk means nothing.
     */
    q?: string
    /** narrowed to the people frozen at, or under, these units */
    orgNodeIds?: readonly string[]
    orgScope?: 'self' | 'subtree'
    /** the kind of person this round froze them as, not what they are now */
    userTypeId?: string
    /**
     * the reader's own reach, when they are here on recording authority
     * rather than as the roster's administrator: intersected in sql, so
     * the page is what they may act on and nothing else
     */
    reach?: { userId: string; permissionCode: string | readonly string[] }
    after?: { path: string; id: string }
    limit: number
  },
) =>
  db
    .query((k) => {
      let query = participantSelection(k)
        .where('BatchParticipant.tenantId', '=', tenantId)
        .where('BatchParticipant.batchId', '=', batchId)
      if (filter.status !== undefined) {
        query = query.where('BatchParticipant.status', '=', filter.status)
      }
      if (filter.q !== undefined && filter.q.trim() !== '') {
        // Both halves of how somebody is named here, because a reader types
        // whichever one they have in front of them. `ilike` rather than a
        // text search configuration: these are names and numbers, not prose,
        // and a stemmer has nothing to offer them.
        const needle = `%${filter.q.trim().replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
        query = query.where(
          sql<boolean>`(u.display_name ilike ${needle} or u.business_no ilike ${needle})`,
        )
      }
      if (filter.reach !== undefined) {
        const reach = filter.reach
        query = query.where((eb) =>
          staffReachOver({
            tenantId,
            batchId,
            userId: reach.userId,
            permissionCode: reach.permissionCode,
            anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
            anchorPath: eb.ref('BatchParticipant.anchorPath'),
          }),
        )
      }
      if (filter.userTypeId !== undefined && filter.userTypeId !== '') {
        query = query.where('BatchParticipant.userTypeId', '=', filter.userTypeId)
      }
      if (filter.orgNodeIds !== undefined && filter.orgNodeIds.length > 0) {
        // against the frozen anchor, not against where the person lives now:
        // the list says who this round admitted and from where
        const orgNodeIds = filter.orgNodeIds
        query = query.where((eb) =>
          eb.exists(
            eb
              .selectFrom('OrgNode as scope')
              .select('scope.id')
              .whereRef('scope.tenantId', '=', 'BatchParticipant.tenantId')
              .where('scope.id', '=', eb.fn.any(uuids(orgNodeIds)))
              .where((q) =>
                filter.orgScope === 'self'
                  ? q('BatchParticipant.assessmentAnchorNodeId', '=', q.ref('scope.id'))
                  : sql<boolean>`exists (
                      select 1 from jsonb_array_elements(${q.ref('BatchParticipant.anchorLineage')}) as step
                       where (step.value ->> 'nodeId')::uuid = ${q.ref('scope.id')}
                    )`,
              ),
          ),
        )
      }
      if (filter.after !== undefined) {
        const after = filter.after
        query = query.where((eb) =>
          eb(
            eb.tuple(
              eb.cast<string>('BatchParticipant.anchorPath', 'text'),
              eb.ref('BatchParticipant.id'),
            ),
            '>',
            eb.tuple(eb.val(after.path), eb.val(after.id)),
          ),
        )
      }
      return query
        .orderBy('BatchParticipant.anchorPath')
        .orderBy('BatchParticipant.id')
        .limit(filter.limit)
        .execute()
    })
    .pipe(
      Effect.map((found) => (found as unknown as Record<string, unknown>[]).map(toParticipantRow)),
    )

// --- the roster as its accounts are read ---
//
// The results page walks the roster by page number, and each row carries
// what that person's claims are waiting on. Counted in sql and only for the
// people on the page: the reader here reads every claim of everybody listed
// (roster administration, or re-determination over them), so the counts say
// nothing the rows behind them would not.

/** one claim, as what it is waiting on */
export interface RosterFilings {
  /** under a first review, or waiting for somebody to be able to take it */
  readonly inReview: number
  /** a round paused to ask its author for more */
  readonly toSupplement: number
  /** a settled claim an appeal or a re-examination is running on */
  readonly reconsidering: number
  /** sent back to its author */
  readonly toRevise: number
  /** a round nobody can take, whichever of the above it belongs to */
  readonly blocked: number
}

export type RosterAttention = keyof RosterFilings

export type RosterOrder = 'unit' | 'name' | 'business-no'

export interface RosterAccountsFilter {
  readonly status?: 'active' | 'excluded'
  /** a name or a business number */
  readonly q?: string
  /** admitted from these units: the anchor itself, or anywhere under it */
  readonly orgNodeIds?: readonly string[]
  readonly orgScope?: 'self' | 'subtree'
  /** only the people with at least one claim waiting on this, or on anything */
  readonly attention?: RosterAttention | 'any'
  readonly reach?: { userId: string; permissionCode: string | readonly string[] }
}

/** the states of a round that has not finished */
const OPEN_ROUND_STATES = ['active', 'blocked', 'awaiting_supplement'] as const

/** which open-round states and claim statuses each count reads */
const FILING_SHAPES: Record<
  RosterAttention,
  { readonly statuses: readonly string[] | null; readonly rounds: readonly string[] | null }
> = {
  inReview: { statuses: ['in_review'], rounds: ['active', 'blocked'] },
  toSupplement: { statuses: null, rounds: ['awaiting_supplement'] },
  reconsidering: { statuses: ['approved', 'rejected'], rounds: ['active', 'blocked'] },
  toRevise: { statuses: ['needs_revision'], rounds: null },
  blocked: { statuses: null, rounds: ['blocked'] },
}

const rosterAccountsQuery = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
) => {
  let query = participantSelection(k)
    .where('BatchParticipant.tenantId', '=', tenantId)
    .where('BatchParticipant.batchId', '=', batchId)
  if (filter.status !== undefined) {
    query = query.where('BatchParticipant.status', '=', filter.status)
  }
  const needle = filter.q?.trim() ?? ''
  if (needle !== '') {
    query = query.where((eb) =>
      eb.or([
        eb('u.displayName', 'ilike', likeContains(needle)),
        eb('u.businessNo', 'ilike', likeContains(needle)),
      ]),
    )
  }
  if (filter.orgNodeIds !== undefined && filter.orgNodeIds.length > 0) {
    const units = [...filter.orgNodeIds]
    // the round's own account of where it drew somebody from, the same
    // lineage its unit tree is built out of: a live node's path would put
    // the filter and the tree in two coordinate systems once a unit moves
    query = query.where((eb) =>
      filter.orgScope === 'self'
        ? eb('BatchParticipant.assessmentAnchorNodeId', '=', eb.fn.any(uuids(units)))
        : sql<boolean>`exists (
            select 1 from jsonb_array_elements(${eb.ref('BatchParticipant.anchorLineage')}) as step
             where (step.value ->> 'nodeId')::uuid = any(${units}::uuid[])
          )`,
    )
  }
  if (filter.reach !== undefined) {
    const reach = filter.reach
    query = query.where((eb) =>
      staffReachOver({
        tenantId,
        batchId,
        userId: reach.userId,
        permissionCode: reach.permissionCode,
        anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
        anchorPath: eb.ref('BatchParticipant.anchorPath'),
      }),
    )
  }
  if (filter.attention !== undefined) {
    // anything at all is every shape a row counts, so the list holds exactly
    // the people whose row shows a count
    const shapes =
      filter.attention === 'any' ? Object.values(FILING_SHAPES) : [FILING_SHAPES[filter.attention]]
    query = query.where((eb) =>
      eb.or(
        shapes.map(({ statuses, rounds }) => {
          let claims = eb
            .selectFrom('Entry as e')
            .select(eb.lit(1).as('one'))
            .whereRef('e.tenantId', '=', 'BatchParticipant.tenantId')
            .whereRef('e.participantId', '=', 'BatchParticipant.id')
          if (statuses !== null) claims = claims.where('e.status', 'in', [...statuses])
          if (rounds !== null) {
            claims = claims.where((inner) =>
              inner.exists(
                inner
                  .selectFrom('ReviewInstance as ri')
                  .select(inner.lit(1).as('one'))
                  .whereRef('ri.tenantId', '=', 'e.tenantId')
                  .whereRef('ri.entryId', '=', 'e.id')
                  .where('ri.state', 'in', [...rounds]),
              ),
            )
          }
          return eb.exists(claims)
        }),
      ),
    )
  }
  return query
}

/**
 * Each order's keys, said once for the page and for a person's place on it:
 * a place counted in any other order would name a page that does not hold
 * them. The membership id comes last in every one, so the order is total.
 */
const ROSTER_ORDER: Record<
  RosterOrder,
  readonly (readonly [
    'u.displayName' | 'u.businessNo' | 'BatchParticipant.id' | RawBuilder<unknown>,
    OrderByModifiers,
  ])[]
> = {
  name: [
    ['u.displayName', 'asc'],
    ['BatchParticipant.id', 'asc'],
  ],
  'business-no': [
    ['u.businessNo', (by) => by.asc().nullsLast()],
    ['BatchParticipant.id', 'asc'],
  ],
  // by unit, the people of one unit are in name order: in the order they
  // were admitted they read as no order
  unit: [
    [sql`batch_participants.anchor_path`, 'asc'],
    ['u.displayName', 'asc'],
    ['BatchParticipant.id', 'asc'],
  ],
}

/**
 * One page of the roster, by page number, and how many the filter matches.
 *
 * Ordered by a total key (ROSTER_ORDER), so a page cannot shuffle under the
 * reader between two requests for it.
 */
export const rosterAccountsPage = (
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
  order: RosterOrder,
  window: { offset: number; limit: number },
) =>
  db
    .query((k) => {
      let ordered = rosterAccountsQuery(k, tenantId, batchId, filter)
      for (const [key, direction] of ROSTER_ORDER[order]) ordered = ordered.orderBy(key, direction)
      return ordered.offset(window.offset).limit(window.limit).execute()
    })
    .pipe(
      Effect.map((found) => (found as unknown as Record<string, unknown>[]).map(toParticipantRow)),
    )

/**
 * Where one person stands in the roster the filter matches, counted from
 * one in the page order; null when the filter does not hold them.
 */
export const rosterAccountsRank = (
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
  order: RosterOrder,
  participantId: string,
) =>
  db
    .query((k) =>
      k
        .selectFrom(
          rosterAccountsQuery(k, tenantId, batchId, filter)
            .clearSelect()
            .select((eb) => [
              'BatchParticipant.id as id',
              eb.fn
                .agg<string>('row_number')
                .over((over) => {
                  let ranked = over
                  for (const [key, direction] of ROSTER_ORDER[order]) {
                    ranked = ranked.orderBy(key, direction)
                  }
                  return ranked
                })
                .as('place'),
            ])
            .as('ranked'),
        )
        .select('ranked.place')
        .where('ranked.id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : Number(row.place))))

/** how many people the same filter matches, across every page */
export const rosterAccountsTotal = (
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
) =>
  db
    .query((k) =>
      k
        .selectFrom(rosterAccountsQuery(k, tenantId, batchId, filter).as('matched'))
        .select((eb) => eb.fn.countAll<string>().as('total'))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => Number(row?.total ?? 0)))

/**
 * What each of these people's claims is waiting on, one count per kind.
 *
 * A claim is counted under every kind it matches: a blocked round is also
 * under review, and "blocked" is said beside that rather than instead of it.
 */
export const rosterFilingsOf = (
  tenantId: string,
  batchId: string,
  participantIds: readonly string[],
) =>
  participantIds.length === 0
    ? Effect.succeed(new Map<string, RosterFilings>())
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .leftJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 'e.tenantId')
                .onRef('ri.entryId', '=', 'e.id')
                .on('ri.state', 'in', [...OPEN_ROUND_STATES]),
            )
            .select(['e.participantId', 'e.status', 'ri.state'])
            .select((eb) => eb.fn.countAll<string>().as('total'))
            .where('e.tenantId', '=', tenantId)
            .where('e.batchId', '=', batchId)
            .where('e.participantId', 'in', [...participantIds])
            .groupBy(['e.participantId', 'e.status', 'ri.state'])
            .execute(),
        )
        .pipe(
          Effect.map((rows): ReadonlyMap<string, RosterFilings> => {
            const counts = new Map<string, Record<RosterAttention, number>>()
            for (const row of rows) {
              const held = counts.get(row.participantId) ?? {
                inReview: 0,
                toSupplement: 0,
                reconsidering: 0,
                toRevise: 0,
                blocked: 0,
              }
              for (const [kind, shape] of Object.entries(FILING_SHAPES) as [
                RosterAttention,
                (typeof FILING_SHAPES)[RosterAttention],
              ][]) {
                const status = shape.statuses === null || shape.statuses.includes(row.status)
                const round =
                  shape.rounds === null || (row.state !== null && shape.rounds.includes(row.state))
                if (status && round) held[kind] += Number(row.total)
              }
              counts.set(row.participantId, held)
            }
            return counts
          }),
        )

/**
 * Which of these ids name somebody on this roster within the reader's reach.
 *
 * Asked once for a page of ids rather than once per id, so a question about
 * twenty people is one statement.
 */
export const participantIdsWithin = (
  tenantId: string,
  batchId: string,
  participantIds: readonly string[],
  reach: { userId: string; permissionCode: string | readonly string[] } | undefined,
) =>
  participantIds.length === 0
    ? Effect.succeed([] as readonly string[])
    : db
        .query((k) => {
          let query = k
            .selectFrom('BatchParticipant')
            .select('BatchParticipant.id')
            .where('BatchParticipant.tenantId', '=', tenantId)
            .where('BatchParticipant.batchId', '=', batchId)
            .where('BatchParticipant.id', 'in', [...participantIds])
          if (reach !== undefined) {
            query = query.where((eb) =>
              staffReachOver({
                tenantId,
                batchId,
                userId: reach.userId,
                permissionCode: reach.permissionCode,
                anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
                anchorPath: eb.ref('BatchParticipant.anchorPath'),
              }),
            )
          }
          return query.execute()
        })
        .pipe(Effect.map((rows) => rows.map((row) => row.id) as readonly string[]))

/** the row for one person in one batch, whatever its status */
/**
 * Somebody's live membership of a batch, which is the whole of what a
 * participant's capabilities are made of.
 *
 * Excluded rows are not membership. They are kept because what a person did
 * while they were in the round is theirs and the round's (§32.47), and a
 * query that returns them to an authorization check turns "taken off the
 * list" into "still allowed to file". Whoever wants the record of a past
 * membership asks the roster, which is where records belong.
 */
export const activeParticipantByUser = (tenantId: string, batchId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select(['id', 'status'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('userId', '=', userId)
        .where('status', '=', 'active')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row ?? null))

export const oneParticipant = (tenantId: string, batchId: string, participantId: string) =>
  db
    .query((k) =>
      participantSelection(k)
        .where('BatchParticipant.tenantId', '=', tenantId)
        .where('BatchParticipant.batchId', '=', batchId)
        .where('BatchParticipant.id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined ? null : toParticipantRow(row as Record<string, unknown>),
      ),
    )

/** where a person stands right now, and as what */
export const userLivePosition = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User')
        .innerJoin('OrgNode as n', (join) =>
          join
            .onRef('n.id', '=', 'User.primaryOrgNodeId')
            .onRef('n.tenantId', '=', 'User.tenantId'),
        )
        .select(['User.id', 'User.enabled', 'User.userTypeId'])
        .select([sql<string>`n.id`.as('nodeId'), sql<string>`n.path::text`.as('nodePath')])
        .where('User.tenantId', '=', tenantId)
        .where('User.id', '=', userId)
        // a deleted person has no live position; callers treat the absence
        // exactly like a person who is not there
        .where('User.deletedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map(
        (row) =>
          (row ?? null) as {
            id: string
            enabled: boolean
            userTypeId: string
            nodeId: string
            nodePath: string
          } | null,
      ),
    )

/** whether this live position falls under any living scope node of the batch */
export const activeElsewhere = (tenantId: string, userId: string, excludingBatchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .innerJoin('AssessmentBatch as b', (join) =>
          join
            .onRef('b.id', '=', 'BatchParticipant.batchId')
            .onRef('b.tenantId', '=', 'BatchParticipant.tenantId'),
        )
        .select([sql<string>`b.id`.as('batchId'), sql<string>`b.name`.as('name')])
        .where('BatchParticipant.tenantId', '=', tenantId)
        .where('BatchParticipant.userId', '=', userId)
        .where('BatchParticipant.status', '=', 'active')
        .where('BatchParticipant.batchId', '!=', excludingBatchId)
        .where('b.status', '!=', 'archived')
        .orderBy('b.id')
        .execute(),
    )
    .pipe(Effect.map((found) => found as { batchId: string; name: string }[]))

/**
 * The frozen snapshot for one person, taken now: one insert, the same shape
 * activation uses, scoped to a single user. Returns nothing when the user is
 * missing - eligibility and scope are the service's questions, asked first.
 */
/**
 * What happened to people's membership, kept for good.
 *
 * The participant row says who is in the round now, and it says it by being
 * overwritten - a readmission clears the withdrawal it replaces. This is
 * where the fact that both happened survives.
 *
 * A whole intake at a time, because that is how intakes arrive: the roster
 * itself is admitted by one statement, and writing its events one round trip
 * per person put a college's worth of serialized inserts inside the batch
 * lock, where no claim can be filed and no review decided.
 */
/** what can happen to somebody's place in a round */
export type ParticipantEventKind =
  | 'included'
  | 'excluded'
  | 'readmitted'
  | 'placement-synced'
  | 'placement-kept'

export const insertParticipantEvents = (input: {
  tenantId: string
  batchId: string
  events: readonly {
    participantId: string
    kind: ParticipantEventKind
    details?: Record<string, unknown>
  }[]
  actorId: string | null
  reason?: string | null
}) =>
  input.events.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('BatchParticipantEvent')
            .values(
              input.events.map((event) => ({
                tenantId: input.tenantId,
                batchId: input.batchId,
                participantId: event.participantId,
                kind: event.kind,
                actorId: input.actorId,
                reason: input.reason ?? null,
                details: sql`${JSON.stringify(event.details ?? {})}::jsonb`,
              })) as never,
            )
            .execute(),
        )
        .pipe(Effect.asVoid)

/** the membership history of one person in one round, oldest first */
export const participantEvents = (tenantId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipantEvent')
        .select(['id', 'kind', 'actorId', 'reason', 'details'])
        .select([epoch('occurred_at').as('occurredAt')])
        .where('tenantId', '=', tenantId)
        .where('participantId', '=', participantId)
        .orderBy('occurredAt')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        (rows as unknown as Record<string, unknown>[]).map((row) => ({
          id: row.id as string,
          kind: row.kind as ParticipantEventKind,
          actorId: (row.actorId ?? null) as string | null,
          reason: (row.reason ?? null) as string | null,
          details: (row.details ?? {}) as Record<string, unknown>,
          occurredAt: msOf(row.occurredAt),
        })),
      ),
    )

export const setParticipantStatus = (
  tenantId: string,
  participantId: string,
  to: 'active' | 'excluded',
  nowMs: number,
  actor?: { userId: string | null; reason: string | null },
) =>
  db.query((k) =>
    k
      .updateTable('BatchParticipant')
      .set(
        to === 'excluded'
          ? ({
              status: 'excluded',
              excludedAt: instant(nowMs),
              excludedBy: actor?.userId ?? null,
              exclusionReason: actor?.reason ?? null,
              updatedAt: sql`now()`,
            } as never)
          : // brought back in: the withdrawal is cleared rather than kept
            // beside a live membership, and the record of it is the event log
            ({
              status: 'active',
              excludedAt: null,
              excludedBy: null,
              exclusionReason: null,
              includedAt: instant(nowMs),
              includedBy: actor?.userId ?? null,
              updatedAt: sql`now()`,
            } as never),
      )
      .where('tenantId', '=', tenantId)
      .where('id', '=', participantId)
      .execute(),
  )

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

// --- options for the batch form ---
//
// Served from this domain rather than by sending the screen to org and auth
// (§22): a batch administrator holds assessment.batch.manage and nothing
// else, so the options a batch form needs are read with that permission or
// they are not readable at all.

/**
 * The units a caller may put a batch in front of, as a tree they can walk.
 *
 * The parent is named rather than the materialized path. The path is the
 * database's own addressing scheme for making subtree queries fast; handing
 * it to a browser publishes the shape and naming of an organization to
 * whoever can see a single leaf of it, and the picker needs no more than
 * which node hangs under which.
 */
export const scopeOptions = (tenantId: string, held: AuthorizationScope) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select(['id', 'name', 'depth', 'orgTypeId', 'sortOrder'])
        .select((eb) => [
          eb
            .selectFrom('OrgNode as parent')
            .select((q) => q.cast<string>('parent.id', 'text').as('id'))
            .whereRef('parent.tenantId', '=', 'OrgNode.tenantId')
            // the path one level up, by ltree's own functions
            .where(
              'parent.path',
              '=',
              sql<string>`subpath(${eb.ref('OrgNode.path')}, 0, nlevel(${eb.ref('OrgNode.path')}) - 1)`,
            )
            .as('parentId'),
        ])
        .where('tenantId', '=', tenantId)
        .where('deletedAt', 'is', null)
        .where((eb) =>
          scopeCoverage(held, {
            id: eb.ref('OrgNode.id'),
            tenantId: eb.ref('OrgNode.tenantId'),
            path: eb.ref('OrgNode.path'),
          }),
        )
        .orderBy(sql`org_nodes.path`)
        .execute(),
    )
    .pipe(
      Effect.map(
        (found) =>
          found as {
            id: string
            name: string
            parentId: string | null
            depth: number
            orgTypeId: string
            sortOrder: number
          }[],
      ),
    )

/** the kinds of these units, named, for a picker that narrows by kind */
export const orgTypesNamed = (tenantId: string, orgTypeIds: readonly string[]) =>
  orgTypeIds.length === 0
    ? Effect.succeed([] as readonly { id: string; name: string }[])
    : db.query((k) =>
        k
          .selectFrom('OrgType')
          .select(['id', 'name'])
          .where('tenantId', '=', tenantId)
          .where('id', 'in', [...orgTypeIds])
          .orderBy('name')
          .orderBy('id')
          .execute(),
      )

export const userTypeOptions = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('UserType')
        .select(['id', 'code', 'name'])
        .where('tenantId', '=', tenantId)
        .where('enabled', '=', true)
        .orderBy('sortOrder')
        .orderBy('name')
        .execute(),
    )
    .pipe(Effect.map((found) => found as { id: string; code: string; name: string }[]))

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
