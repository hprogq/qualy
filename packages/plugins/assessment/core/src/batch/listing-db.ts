import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { staffReachOver } from '../access/db.ts'
import { db } from '../db/sql.ts'
import { type BatchRow, batchSelection, currentPhaseName, toBatchRow } from './db.ts'
import { batchRow, isStaff, visibleTo, withinReach } from './visibility.ts'

// Rounds as a list: for whoever runs them, for whoever is in them, and for
// whoever looks at one person.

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
