import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf } from '../db/sql.ts'

// The sections questions count in.

export interface ScoreGroupRow {
  id: string
  /** the group this one adds up into; null is a top-level group */
  parentGroupId: string | null
  name: string
  cap: string | null
  floor: string | null
  sortOrder: number
  /**
   * The questions this group actually asks: the number a reader is given.
   * A draft has been composed and asked of nobody, a voided one has been
   * withdrawn, and neither is worth anything against this group's cap.
   */
  activeItemCount: number
  /**
   * Every question filed under this group, whatever state each is in. The
   * other reading, and the one removal needs: a group somebody is still
   * composing into is a group in use.
   */
  heldItemCount: number
  createdAt: number
}

export const groupsOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ScoreGroup')
        .select(['id', 'parentGroupId', 'name', 'sortOrder'])
        .select((eb) => {
          const items = () =>
            eb
              .selectFrom('AssessmentItem as ai')
              .select((count) => count.fn.countAll<string>().as('n'))
              .whereRef('ai.tenantId', '=', 'ScoreGroup.tenantId')
              .whereRef('ai.batchId', '=', 'ScoreGroup.batchId')
              .whereRef('ai.scoreGroupId', '=', 'ScoreGroup.id')
          return [
            eb.cast<string | null>('cap', 'text').as('capText'),
            eb.cast<string | null>('floor', 'text').as('floorText'),
            epoch('score_groups.created_at').as('createdMs'),
            // two counts because two things are being asked, and one number
            // cannot answer both: what the group holds decides whether it may
            // be removed, what it asks is what a reader is told
            items().as('heldCount'),
            items().where('ai.status', '=', 'active').as('activeCount'),
          ]
        })
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('sortOrder')
        .orderBy('id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): ScoreGroupRow => ({
          id: row.id,
          parentGroupId: row.parentGroupId ?? null,
          name: row.name,
          cap: row.capText,
          floor: row.floorText,
          sortOrder: row.sortOrder,
          activeItemCount: Number(row.activeCount),
          heldItemCount: Number(row.heldCount),
          createdAt: msOf(row.createdMs),
        })),
      ),
    )

export const insertGroup = (input: {
  tenantId: string
  batchId: string
  parentGroupId: string | null
  name: string
  cap: string | null
  floor: string | null
  sortOrder: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('ScoreGroup')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          parentGroupId: input.parentGroupId,
          name: input.name,
          cap: input.cap,
          floor: input.floor,
          sortOrder: input.sortOrder,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as { id: unknown }).id)))

export const updateGroup = (input: {
  tenantId: string
  batchId: string
  id: string
  parentGroupId: string | null
  name: string
  cap: string | null
  floor: string | null
  sortOrder: number
}) =>
  db.query((k) =>
    k
      .updateTable('ScoreGroup')
      .set({
        parentGroupId: input.parentGroupId,
        name: input.name,
        cap: input.cap,
        floor: input.floor,
        sortOrder: input.sortOrder,
        updatedAt: sql`now()`,
      })
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where('id', '=', input.id)
      .execute(),
  )

/** the version a save of the whole tree must state, or null if no such batch */
export const scoreGroupsVersionOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentBatch')
        .select('scoreGroupsVersion')
        .where('tenantId', '=', tenantId)
        .where('id', '=', batchId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : Number(row.scoreGroupsVersion))))

/** serialized by the batch row lock the replacement already holds */
export const bumpScoreGroupsVersion = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .updateTable('AssessmentBatch')
      .set({ scoreGroupsVersion: sql`score_groups_version + 1`, updatedAt: sql`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', batchId)
      .execute(),
  )

export const deleteGroups = (tenantId: string, batchId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .deleteFrom('ScoreGroup')
          .where('tenantId', '=', tenantId)
          .where('batchId', '=', batchId)
          .where('id', 'in', [...ids])
          .execute(),
      )
