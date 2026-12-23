import { Effect } from 'effect'
import { sql } from 'kysely'
import { readEntryChannels, type EntryChannel } from './channels.ts'
import type { ResolvedPolicy } from '../review/chain.ts'
import { db } from '../server/db.ts'

// The item and score-group rows, as the configuration screens need them.
// Same conventions as the batch queries next door: instants leave as epoch
// milliseconds, jsonb comes back parsed, amounts stay strings.

const epoch = (column: string) =>
  sql<number | null>`(extract(epoch from ${sql.ref(column)}) * 1000)::float8`

const msOf = (value: unknown): number =>
  value instanceof Date ? value.getTime() : Number(value ?? 0)

const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`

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

export interface ItemRevisionRow {
  id: string
  revisionNo: number
  /** the doors open on this configuration; empty for a derived question */
  entryChannels: readonly EntryChannel[]
  formConfig: unknown
  scoringConfig: unknown
  /** the compiled execution plan */
  scoringPlan: unknown
  reviewPolicy: unknown
  displayConfig: unknown
  createdBy: string
  reason: string | null
  createdAt: number
}

export interface ItemRow {
  id: string
  batchId: string
  itemType: string
  title: string
  scoreGroupId: string
  maxEntries: number | null
  sortOrder: number
  status: 'draft' | 'active' | 'voided'
  /** why the question was withdrawn, as the administrator wrote it */
  voidReason: string | null
  currentRevisionId: string | null
  createdAt: number
}

const itemColumns = [
  'id',
  'batchId',
  'itemType',
  'title',
  'scoreGroupId',
  'maxEntries',
  'sortOrder',
  'status',
  'voidReason',
  'currentRevisionId',
] as const

const toItem = (row: Record<string, unknown>): ItemRow => ({
  id: String(row['id']),
  batchId: String(row['batchId']),
  itemType: String(row['itemType']),
  title: String(row['title']),
  scoreGroupId: String(row['scoreGroupId']),
  maxEntries: row['maxEntries'] == null ? null : Number(row['maxEntries']),
  sortOrder: Number(row['sortOrder']),
  status: String(row['status']) as ItemRow['status'],
  voidReason: row['voidReason'] == null ? null : String(row['voidReason']),
  currentRevisionId: row['currentRevisionId'] == null ? null : String(row['currentRevisionId']),
  createdAt: msOf(row['createdMs']),
})

export const itemsOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select(itemColumns)
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('sortOrder')
        .orderBy('createdAt')
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => toItem(row as Record<string, unknown>))))

/** how many questions a batch holds, in any state */
export const itemCountOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

/** the place after every question a group holds, where one that says nothing goes */
export const nextPlaceIn = (tenantId: string, batchId: string, scoreGroupId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select((eb) => eb.fn.max('sortOrder').as('last'))
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('scoreGroupId', '=', scoreGroupId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row?.last == null ? 0 : Number(row.last) + 1)))

export const itemOf = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select(itemColumns)
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', itemId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toItem(row as Record<string, unknown>) : null)))

export const insertItem = (input: {
  tenantId: string
  batchId: string
  itemType: string
  title: string
  scoreGroupId: string
  maxEntries: number | null
  sortOrder: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('AssessmentItem')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          itemType: input.itemType,
          title: input.title,
          scoreGroupId: input.scoreGroupId,
          maxEntries: input.maxEntries,
          sortOrder: input.sortOrder,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as { id: unknown }).id)))

export const updateItemFields = (input: {
  tenantId: string
  itemId: string
  fields: {
    title?: string
    scoreGroupId?: string
    maxEntries?: number | null
    sortOrder?: number
    /** only while nothing has been filed: what kind of question this is */
    itemType?: string
  }
}) =>
  db.query((k) =>
    k
      .updateTable('AssessmentItem')
      .set({
        ...(input.fields.title !== undefined ? { title: input.fields.title } : {}),
        ...(input.fields.itemType !== undefined ? { itemType: input.fields.itemType } : {}),
        ...(input.fields.scoreGroupId !== undefined
          ? { scoreGroupId: input.fields.scoreGroupId }
          : {}),
        ...(input.fields.maxEntries !== undefined ? { maxEntries: input.fields.maxEntries } : {}),
        ...(input.fields.sortOrder !== undefined ? { sortOrder: input.fields.sortOrder } : {}),
        updatedAt: sql`now()`,
      })
      .where('tenantId', '=', input.tenantId)
      .where('id', '=', input.itemId)
      .execute(),
  )

const revisionColumns = [
  'id',
  'revisionNo',
  'entryChannels',
  'formConfig',
  'scoringConfig',
  'scoringPlan',
  'reviewPolicy',
  'displayConfig',
  'createdBy',
  'reason',
] as const

const toRevision = (row: Record<string, unknown>): ItemRevisionRow => ({
  id: String(row['id']),
  revisionNo: Number(row['revisionNo']),
  entryChannels: readEntryChannels(row['entryChannels']),
  formConfig: row['formConfig'],
  scoringConfig: row['scoringConfig'],
  scoringPlan: row['scoringPlan'],
  reviewPolicy: row['reviewPolicy'],
  displayConfig: row['displayConfig'],
  createdBy: String(row['createdBy']),
  reason: row['reason'] == null ? null : String(row['reason']),
  createdAt: msOf(row['createdMs']),
})

export const revisionOf = (tenantId: string, revisionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItemRevision')
        .select(revisionColumns)
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', revisionId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toRevision(row as Record<string, unknown>) : null)))

/**
 * Revisions by their own ids.
 *
 * For a reader that has already read which revision each question names:
 * chasing the pointer a second time answers from a later moment than the
 * question came from, which is how a report ends up mixing two of them.
 */
export const revisionsByIdOf = (tenantId: string, revisionIds: readonly string[]) =>
  revisionIds.length === 0
    ? Effect.succeed(new Map<string, ItemRevisionRow>())
    : db
        .query((k) =>
          k
            .selectFrom('AssessmentItemRevision')
            .select(revisionColumns)
            .select(['itemId'])
            .select([epoch('created_at').as('createdMs')])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...revisionIds])
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row) => [
                  String((row as Record<string, unknown>)['id']),
                  toRevision(row as Record<string, unknown>),
                ]),
              ),
          ),
        )

/** one page of a question's revisions, newest first, each with who saved it */
export const revisionPageOf = (
  tenantId: string,
  itemId: string,
  page: { readonly before?: number | undefined; readonly limit: number },
) =>
  db
    .query((k) => {
      const all = k
        .selectFrom('AssessmentItemRevision as r')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'r.tenantId').onRef('u.id', '=', 'r.createdBy'),
        )
        .select(revisionColumns.map((column) => `r.${column}` as const))
        .select(['u.displayName as authorName'])
        .select([epoch('r.created_at').as('createdMs')])
        .where('r.tenantId', '=', tenantId)
        .where('r.itemId', '=', itemId)
      return (page.before === undefined ? all : all.where('r.revisionNo', '<', page.before))
        .orderBy('r.revisionNo', 'desc')
        .limit(page.limit)
        .execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          ...toRevision(row as Record<string, unknown>),
          authorName: row.authorName ?? null,
        })),
      ),
    )

export const revisionsOf = (tenantId: string, itemIds: readonly string[]) =>
  itemIds.length === 0
    ? Effect.succeed(new Map<string, ItemRevisionRow>())
    : db
        .query((k) =>
          k
            .selectFrom('AssessmentItemRevision')
            .select(revisionColumns)
            .select(['itemId'])
            .select([epoch('created_at').as('createdMs')])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', (qb) =>
              qb
                .selectFrom('AssessmentItem')
                .select('currentRevisionId')
                .where('tenantId', '=', tenantId)
                .where('id', 'in', [...itemIds])
                .where('currentRevisionId', 'is not', null),
            )
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row) => [
                  String((row as Record<string, unknown>)['itemId']),
                  toRevision(row as Record<string, unknown>),
                ]),
              ),
          ),
        )

export const insertItemRevision = (input: {
  tenantId: string
  itemId: string
  revisionNo: number
  entryChannels: readonly EntryChannel[]
  formConfig: unknown
  scoringConfig: unknown
  scoringPlan: unknown
  reviewPolicy: unknown
  displayConfig: unknown
  createdBy: string
  reason: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('AssessmentItemRevision')
        .values({
          tenantId: input.tenantId,
          itemId: input.itemId,
          revisionNo: input.revisionNo,
          entryChannels: jsonb([...input.entryChannels]),
          formConfig: jsonb(input.formConfig),
          scoringConfig: jsonb(input.scoringConfig),
          scoringPlan: jsonb(input.scoringPlan),
          reviewPolicy: jsonb(input.reviewPolicy),
          displayConfig: jsonb(input.displayConfig),
          createdBy: input.createdBy,
          reason: input.reason,
        } as never)
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as { id: unknown }).id)))

/**
 * Batch-mints recognition identities in one round trip. The ordinal column
 * makes the mapping deterministic: the nth minted id belongs to the nth
 * unminted recognition, by contract rather than by whatever order the
 * server happened to emit rows in.
 */
export const mintRecognitionIds = (count: number) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        select n, uuidv7() as id
        from generate_series(1, ${count}) as n
        order by n
      `.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows.map((row) => row.id)))

export const nextRevisionNo = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItemRevision')
        .select((eb) => eb(eb.fn.coalesce(eb.fn.max('revisionNo'), eb.lit(0)), '+', 1).as('next'))
        .where('tenantId', '=', tenantId)
        .where('itemId', '=', itemId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.next)))

export const setCurrentRevision = (tenantId: string, itemId: string, revisionId: string) =>
  db.query((k) =>
    k
      .updateTable('AssessmentItem')
      .set({ currentRevisionId: revisionId, updatedAt: sql`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', itemId)
      .execute(),
  )

/** whether any entry, in any state, has ever been filed against this item */
export const itemHasEntries = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('itemId', '=', itemId)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether some phase's item allowance names this item and nothing else.
 *
 * An allowance with no rows means "every item", so the cascade behind
 * phase_item_scopes may narrow an allowance but must never empty one: the
 * last row leaving would open the phase to every question in the round
 * instead of closing it. Only the plan may hand an allowance back.
 */
export const itemAloneInPhaseScope = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('PhaseItemScope as scope')
        .select('scope.phaseId')
        .where('scope.tenantId', '=', tenantId)
        .where('scope.itemId', '=', itemId)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('PhaseItemScope as sibling')
                .select(sql<number>`1`.as('one'))
                .whereRef('sibling.tenantId', '=', 'scope.tenantId')
                .whereRef('sibling.phaseId', '=', 'scope.phaseId')
                .where('sibling.itemId', '<>', itemId),
            ),
          ),
        )
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** every active item's current configuration, for the range impact check */
export const currentBatchConfigs = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .innerJoin('AssessmentItemRevision', (join) =>
          join
            .onRef('AssessmentItemRevision.tenantId', '=', 'AssessmentItem.tenantId')
            .onRef('AssessmentItemRevision.id', '=', 'AssessmentItem.currentRevisionId'),
        )
        .select([
          'AssessmentItem.id as itemId',
          'AssessmentItem.itemType as itemType',
          'AssessmentItemRevision.formConfig as formConfig',
        ])
        .where('AssessmentItem.tenantId', '=', tenantId)
        .where('AssessmentItem.batchId', '=', batchId)
        .where('AssessmentItem.status', '=', 'active')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const record = row as Record<string, unknown>
          return {
            itemId: String(record['itemId']),
            itemType: String(record['itemType']),
            formConfig: record['formConfig'],
          }
        }),
      ),
    )

/**
 * What every live claim of a batch currently stands determined as, and the
 * question version that determined it: a determination can be held to the
 * material window as much as a filing is, so the range impact check reads
 * both.
 */
export const liveBatchRecognitions = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .selectFrom('Entry')
      .innerJoin('EntryRecognition', (join) =>
        join
          .onRef('EntryRecognition.tenantId', '=', 'Entry.tenantId')
          .onRef('EntryRecognition.id', '=', 'Entry.currentRecognitionId'),
      )
      .select([
        'Entry.id as entryId',
        'Entry.itemId as itemId',
        'EntryRecognition.itemRevisionId as itemRevisionId',
        'EntryRecognition.values as values',
      ])
      .where('Entry.tenantId', '=', tenantId)
      .where('Entry.batchId', '=', batchId)
      .where('Entry.status', 'in', ['in_review', 'approved'])
      .execute(),
  )

/**
 * The doors each active question of a batch is open through, and nothing
 * else of its configuration: a participant's round list asks this on every
 * poll, and needs no form, rule or chain to answer whether filing is open.
 */
export const activeItemChannelsOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .innerJoin('AssessmentItemRevision', (join) =>
          join
            .onRef('AssessmentItemRevision.tenantId', '=', 'AssessmentItem.tenantId')
            .onRef('AssessmentItemRevision.id', '=', 'AssessmentItem.currentRevisionId'),
        )
        .select([
          'AssessmentItem.id as itemId',
          'AssessmentItem.itemType as itemType',
          'AssessmentItemRevision.entryChannels as entryChannels',
        ])
        .where('AssessmentItem.tenantId', '=', tenantId)
        .where('AssessmentItem.batchId', '=', batchId)
        .where('AssessmentItem.status', '=', 'active')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          itemId: String(row.itemId),
          itemType: String(row.itemType),
          entryChannels: readEntryChannels(row.entryChannels),
        })),
      ),
    )

/**
 * Every live entry of a batch with what its payload decodes by, for the
 * material-range impact check: each row carries its own item revision's form
 * and its item's driver, because history decodes by what it cited, never by
 * what the item says today.
 */
export const liveBatchPayloads = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .innerJoin('EntryRevision', (join) =>
          join
            .onRef('EntryRevision.tenantId', '=', 'Entry.tenantId')
            .onRef('EntryRevision.id', '=', 'Entry.currentRevisionId'),
        )
        .innerJoin('AssessmentItemRevision', (join) =>
          join
            .onRef('AssessmentItemRevision.tenantId', '=', 'Entry.tenantId')
            .onRef('AssessmentItemRevision.id', '=', 'EntryRevision.itemRevisionId'),
        )
        .innerJoin('AssessmentItem', (join) =>
          join
            .onRef('AssessmentItem.tenantId', '=', 'Entry.tenantId')
            .onRef('AssessmentItem.id', '=', 'Entry.itemId'),
        )
        .select([
          'Entry.id as entryId',
          'Entry.itemId as itemId',
          'AssessmentItem.itemType as itemType',
          'AssessmentItemRevision.formConfig as formConfig',
          'EntryRevision.payload as payload',
        ])
        .where('Entry.tenantId', '=', tenantId)
        .where('Entry.batchId', '=', batchId)
        .where('Entry.status', 'in', ['in_review', 'approved'])
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const record = row as Record<string, unknown>
          return {
            entryId: String(record['entryId']),
            itemId: String(record['itemId']),
            itemType: String(record['itemType']),
            formConfig: record['formConfig'],
            payload: record['payload'],
          }
        }),
      ),
    )

/**
 * The revisions a configuration change must still be able to read: the
 * current revision of every entry of this item that is in review or approved.
 *
 * Draft and rejected entries are absent on purpose - they re-enter through
 * the new form, so the new configuration owes them nothing.
 */
/**
 * Every answer to this question that is not a draft, with the form it was
 * written under.
 *
 * The form comes along because asking whether an answer survives a new
 * configuration means reading it as an answer to the old one first: which
 * field each slot belonged to, and whether that field is still the same
 * question. Without it the only thing to compare is slot names, and a
 * reordered or trimmed form reads as a broken one.
 *
 * It comes along by reference, though: an item has a handful of revisions
 * and a running question has thousands of answers, so joining the form onto
 * every row shipped the same configuration once per answer.
 */
export interface LiveEntryRow {
  entryId: string
  status: 'in_review' | 'approved'
  reviewInstanceId: string | null
  entryRevisionId: string
  payload: unknown
  itemRevisionId: string
  formConfig: unknown
  /** what it currently stands recognised as, where it stands as anything */
  recognitionId: string | null
  recognition: Record<string, unknown> | null
  /**
   * A fact the office recorded or an import carried in. Nobody can revise
   * one, so it is never handed back: it is corrected by voiding and
   * recording again.
   */
  administrative: boolean
}

/**
 * The determinations open sittings have already frozen for this question.
 *
 * A configuration change has to answer for these the same way it answers for
 * approved claims: they are what those rounds would settle on, and a plan
 * that would not accept them turns a sitting mid-vote into one that cannot
 * conclude.
 */
export const frozenProposalsOfItem = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPanel')
        .innerJoin('ReviewInstance', (join) =>
          join
            .onRef('ReviewInstance.tenantId', '=', 'ReviewPanel.tenantId')
            .onRef('ReviewInstance.id', '=', 'ReviewPanel.reviewInstanceId'),
        )
        .innerJoin('Entry', (join) =>
          join
            .onRef('Entry.tenantId', '=', 'ReviewInstance.tenantId')
            .onRef('Entry.id', '=', 'ReviewInstance.entryId'),
        )
        .select(['ReviewInstance.entryId as entryId', 'ReviewPanel.recognitionPayload as values'])
        .where('ReviewPanel.tenantId', '=', tenantId)
        .where('Entry.itemId', '=', itemId)
        .where('ReviewPanel.state', '=', 'open')
        .where('ReviewPanel.recognitionLockedAt', 'is not', null)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const one = row as Record<string, unknown>
          return {
            entryId: String(one['entryId']),
            values: (one['values'] ?? {}) as Record<string, unknown>,
          }
        }),
      ),
    )

/** every round of this question still open, with where it is standing */
export interface OpenRoundRow {
  id: string
  entryId: string
  revisionId: string
  participantId: string
  state: 'active' | 'blocked' | 'awaiting_supplement'
  route: 'normal' | 'escalation'
  stageId: string
  /** how this round began, so a replacement can begin the same way */
  origin: string
  appealedInstanceId: string | null
  /** the determination contested, where the appeal named one instead of a round */
  appealedRecognitionId: string | null
  /** the revocation contested, where the conclusion was one */
  appealedEventId: string | null
  /** who wrote the filing under review: the other half of self-review */
  actorId: string
  /** the routes the round froze, for asking what stood before its step */
  effectivePolicy: ResolvedPolicy
  /**
   * The contract this round determines under, frozen when it opened.
   *
   * A round judges by the contract it began with, and scoring reads the
   * question's current one - so a configuration change has to answer for
   * what these rounds are still allowed to produce.
   */
  recognitionRevisionId: string
  /** whether the claim's round pointer names this round */
  claimStandsOnIt: boolean
}

export const openRoundsOfItem = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .innerJoin('EntryRevision as er', (join) =>
          join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
        )
        .select([
          'ri.id',
          'ri.entryId',
          'ri.revisionId',
          'ri.state',
          'ri.currentRoute',
          'ri.currentStageId',
          'ri.origin',
          'ri.appealedInstanceId',
          'ri.appealedRecognitionId',
          'ri.appealedEventId',
          'ri.effectivePolicy',
          'ri.recognitionRevisionId',
          'e.participantId',
          'er.actorId',
        ])
        .select(
          sql<boolean>`coalesce(e.current_review_instance_id = ri.id, false)`.as('claimStandsOnIt'),
        )
        .where('ri.tenantId', '=', tenantId)
        .where('e.itemId', '=', itemId)
        .where('ri.state', 'in', ['active', 'blocked', 'awaiting_supplement'])
        .orderBy('ri.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): OpenRoundRow => ({
          id: String(row.id),
          entryId: String(row.entryId),
          revisionId: String(row.revisionId),
          participantId: String(row.participantId),
          state: row.state as OpenRoundRow['state'],
          route: row.currentRoute as OpenRoundRow['route'],
          stageId: String(row.currentStageId),
          origin: String(row.origin),
          appealedInstanceId:
            row.appealedInstanceId == null ? null : String(row.appealedInstanceId),
          appealedRecognitionId:
            row.appealedRecognitionId == null ? null : String(row.appealedRecognitionId),
          appealedEventId: row.appealedEventId == null ? null : String(row.appealedEventId),
          actorId: String(row.actorId),
          effectivePolicy: row.effectivePolicy,
          recognitionRevisionId: String(row.recognitionRevisionId),
          claimStandsOnIt: row.claimStandsOnIt === true,
        })),
      ),
    )

export const liveEntryPayloads = (tenantId: string, itemId: string) =>
  Effect.gen(function* () {
    const rows = yield* db.query((k) =>
      k
        .selectFrom('Entry')
        .innerJoin('EntryRevision', (join) =>
          join
            .onRef('EntryRevision.tenantId', '=', 'Entry.tenantId')
            .onRef('EntryRevision.id', '=', 'Entry.currentRevisionId'),
        )
        .leftJoin('EntryRecognition', (join) =>
          join
            .onRef('EntryRecognition.tenantId', '=', 'Entry.tenantId')
            .onRef('EntryRecognition.id', '=', 'Entry.currentRecognitionId'),
        )
        .select([
          'Entry.id as entryId',
          'Entry.status as status',
          'Entry.source as entrySource',
          'Entry.currentReviewInstanceId as reviewInstanceId',
          'EntryRevision.id as entryRevisionId',
          'EntryRevision.payload as payload',
          'EntryRevision.itemRevisionId as itemRevisionId',
          // what this claim already stands recognised as: a configuration
          // change has to answer for it too, not only for the material
          'EntryRecognition.id as recognitionId',
          'EntryRecognition.values as recognitionValues',
        ])
        .where('Entry.tenantId', '=', tenantId)
        .where('Entry.itemId', '=', itemId)
        .where('Entry.status', 'in', ['in_review', 'approved'])
        .execute(),
    )
    const revisionIds = [
      ...new Set(rows.map((row) => String((row as Record<string, unknown>)['itemRevisionId']))),
    ]
    // the forms these answers were written under, one row per form rather
    // than one per answer: an item has a handful of revisions whatever the
    // size of its roster
    const forms = new Map<string, unknown>()
    if (revisionIds.length > 0) {
      const configs = yield* db.query((k) =>
        k
          .selectFrom('AssessmentItemRevision')
          .select(['id', 'formConfig'])
          .where('tenantId', '=', tenantId)
          .where('id', 'in', revisionIds)
          .execute(),
      )
      for (const config of configs) {
        const record = config as Record<string, unknown>
        forms.set(String(record['id']), record['formConfig'])
      }
    }
    return rows.map((row): LiveEntryRow => {
      const one = row as Record<string, unknown>
      const itemRevisionId = String(one['itemRevisionId'])
      return {
        entryId: String(one['entryId']),
        status: String(one['status']) as LiveEntryRow['status'],
        reviewInstanceId: one['reviewInstanceId'] === null ? null : String(one['reviewInstanceId']),
        entryRevisionId: String(one['entryRevisionId']),
        payload: one['payload'],
        itemRevisionId,
        formConfig: forms.get(itemRevisionId) ?? null,
        recognitionId: one['recognitionId'] === null ? null : String(one['recognitionId']),
        recognition:
          one['recognitionValues'] === null || one['recognitionValues'] === undefined
            ? null
            : (one['recognitionValues'] as Record<string, unknown>),
        administrative: one['entrySource'] === 'record' || one['entrySource'] === 'import',
      }
    })
  })

/**
 * A draft-batch question leaves without ceremony: the projection lets go of
 * its revision, the revisions go, the row goes. Only callable where nothing
 * ever happened - the service refuses when any entry exists.
 */
export const deleteItemRows = (tenantId: string, itemId: string) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      k
        .updateTable('AssessmentItem')
        .set({ currentRevisionId: null })
        .where('tenantId', '=', tenantId)
        .where('id', '=', itemId)
        .execute(),
    )
    yield* db.query((k) =>
      k
        .deleteFrom('AssessmentItemRevision')
        .where('tenantId', '=', tenantId)
        .where('itemId', '=', itemId)
        .execute(),
    )
    yield* db.query((k) =>
      k
        .deleteFrom('AssessmentItem')
        .where('tenantId', '=', tenantId)
        .where('id', '=', itemId)
        .execute(),
    )
  })

/**
 * active -> voided with its record, or draft/voided -> active clean.
 *
 * The CAS names the states the move is legal from, so publishing a draft and
 * restoring a voided question are the same write with different origins, and
 * neither can move a question that somebody else already moved.
 */
export const setItemLifecycle = (
  input:
    | { tenantId: string; itemId: string; to: 'voided'; actorId: string; reason: string }
    | { tenantId: string; itemId: string; to: 'active' },
) =>
  db
    .query((k) =>
      k
        .updateTable('AssessmentItem')
        .set(
          input.to === 'voided'
            ? {
                status: 'voided',
                voidedAt: sql`now()`,
                voidedBy: input.actorId,
                voidReason: input.reason,
                updatedAt: sql`now()`,
              }
            : {
                status: 'active',
                voidedAt: null,
                voidedBy: null,
                voidReason: null,
                updatedAt: sql`now()`,
              },
        )
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.itemId)
        .where('status', 'in', input.to === 'voided' ? ['active'] : ['draft', 'voided'])
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))
