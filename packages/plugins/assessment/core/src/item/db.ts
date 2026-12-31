import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, jsonb, msOf } from '../db/sql.ts'
import { type EntryChannel, readEntryChannels } from './channels.ts'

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
  /** what other plugins kept of the question then, each under its own name */
  parts: Readonly<Record<string, unknown>>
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
  'parts',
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
  parts: (row['parts'] ?? {}) as Readonly<Record<string, unknown>>,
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
  parts: Readonly<Record<string, unknown>>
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
          parts: jsonb(input.parts),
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
