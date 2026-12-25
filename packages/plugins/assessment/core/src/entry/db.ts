import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, instant, jsonb, msOf, msOrNull } from '../db/sql.ts'

// The entry rows, their revisions, the material they cite and the record of
// what happened to them. Same conventions as the neighbouring modules: epoch
// milliseconds out, jsonb parsed, no floats.

export type EntryStatus =
  | 'draft'
  | 'in_review'
  /** sent back because the question changed under it, or by an intervention */
  | 'needs_revision'
  | 'approved'
  | 'rejected'
  | 'voided'
export type EntrySource = 'self' | 'proxy' | 'record' | 'import' | 'system'

export interface EntryRow {
  id: string
  batchId: string
  itemId: string
  participantId: string
  currentRevisionId: string | null
  /** the version last handed in, which everybody but its owner reads; null for a draft never sent */
  lastSubmittedRevisionId: string | null
  currentReviewInstanceId: string | null
  /** what it currently stands recognised as, which is what an appeal contests */
  currentRecognitionId: string | null
  status: EntryStatus
  /** until when a claim sent back may be revised and handed in again; null for any other */
  reviseBy: number | null
  source: EntrySource
  createdAt: number
}

const entryColumns = [
  'id',
  'batchId',
  'itemId',
  'participantId',
  'currentRevisionId',
  'lastSubmittedRevisionId',
  'currentReviewInstanceId',
  'currentRecognitionId',
  'status',
  'source',
] as const

const toEntry = (row: Record<string, unknown>): EntryRow => ({
  id: String(row['id']),
  batchId: String(row['batchId']),
  itemId: String(row['itemId']),
  participantId: String(row['participantId']),
  currentRevisionId: row['currentRevisionId'] == null ? null : String(row['currentRevisionId']),
  lastSubmittedRevisionId:
    row['lastSubmittedRevisionId'] == null ? null : String(row['lastSubmittedRevisionId']),
  currentReviewInstanceId:
    row['currentReviewInstanceId'] == null ? null : String(row['currentReviewInstanceId']),
  currentRecognitionId:
    row['currentRecognitionId'] == null ? null : String(row['currentRecognitionId']),
  status: String(row['status']) as EntryStatus,
  source: String(row['source']) as EntrySource,
  reviseBy: msOrNull(row['reviseMs']),
  createdAt: msOf(row['createdMs']),
})

export const entryOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(entryColumns)
        .select([epoch('created_at').as('createdMs'), epoch('revise_by').as('reviseMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', entryId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toEntry(row as Record<string, unknown>) : null)))

export const insertEntry = (input: {
  tenantId: string
  batchId: string
  itemId: string
  participantId: string
  source: EntrySource
  status: EntryStatus
}) =>
  db
    .query((k) =>
      k
        .insertInto('Entry')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          itemId: input.itemId,
          participantId: input.participantId,
          source: input.source,
          status: input.status,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as { id: unknown }).id)))

/** how many facts one write has to have added for the planner's picture of them to be refreshed */
export const STATISTICS_REFRESH_AT = 200

/**
 * The planner's picture of the entry tables, taken again.
 *
 * A write that adds a few thousand facts to one round leaves the statistics
 * describing a table without them until autovacuum next analyzes it, which on
 * a large table is far away: meanwhile every query about that round is planned
 * for the handful of rows the statistics remember, and the first readers of a
 * fresh import paid for it on every page. Run after the write has committed,
 * never inside it: it takes no lock a writer waits for, but a transaction has
 * no business holding the batch while it samples.
 */
export const refreshEntryStatistics = db.query((k) =>
  sql`analyze entries, entry_revisions, entry_recognitions`.execute(k),
)

/** new entries, many at once, under ids their writer chose (entry/uuid-v7.ts) */
export const insertEntriesWithIds = (
  rows: readonly {
    readonly id: string
    readonly tenantId: string
    readonly batchId: string
    readonly itemId: string
    readonly participantId: string
    readonly source: EntrySource
    readonly status: EntryStatus
  }[],
) =>
  rows.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .insertInto('Entry')
          .values(
            rows.map((row) => ({
              id: row.id,
              tenantId: row.tenantId,
              batchId: row.batchId,
              itemId: row.itemId,
              participantId: row.participantId,
              source: row.source,
              status: row.status,
            })),
          )
          .execute(),
      )

export interface EntryRevisionRow {
  id: string
  revisionNo: number
  itemRevisionId: string
  payload: unknown
  actorId: string
  subjectId: string
  source: EntrySource
  note: string | null
  createdAt: number
}

export const entryRevisionOf = (tenantId: string, revisionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevision')
        .select([
          'id',
          'revisionNo',
          'itemRevisionId',
          'payload',
          'actorId',
          'subjectId',
          'source',
          'note',
        ])
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', revisionId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row
          ? ({
              id: String((row as Record<string, unknown>)['id']),
              revisionNo: Number((row as Record<string, unknown>)['revisionNo']),
              itemRevisionId: String((row as Record<string, unknown>)['itemRevisionId']),
              payload: (row as Record<string, unknown>)['payload'],
              actorId: String((row as Record<string, unknown>)['actorId']),
              subjectId: String((row as Record<string, unknown>)['subjectId']),
              source: String((row as Record<string, unknown>)['source']) as EntrySource,
              note: (row as Record<string, unknown>)['note'] as string | null,
              createdAt: msOf((row as Record<string, unknown>)['createdMs']),
            } satisfies EntryRevisionRow)
          : null,
      ),
    )

export const nextEntryRevisionNo = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevision')
        .select((eb) => eb(eb.fn.coalesce(eb.fn.max('revisionNo'), eb.lit(0)), '+', 1).as('next'))
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.next)))

export const insertEntryRevision = (input: {
  tenantId: string
  entryId: string
  itemId: string
  itemRevisionId: string
  revisionNo: number
  payload: unknown
  actorId: string
  subjectId: string
  source: EntrySource
  note: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('EntryRevision')
        .values({
          tenantId: input.tenantId,
          entryId: input.entryId,
          itemId: input.itemId,
          itemRevisionId: input.itemRevisionId,
          revisionNo: input.revisionNo,
          payload: jsonb(input.payload),
          actorId: input.actorId,
          subjectId: input.subjectId,
          source: input.source,
          note: input.note,
        } as never)
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as { id: unknown }).id)))

/** first revisions, many at once, under ids their writer chose */
export const insertEntryRevisionsWithIds = (
  rows: readonly {
    readonly id: string
    readonly tenantId: string
    readonly entryId: string
    readonly itemId: string
    readonly itemRevisionId: string
    readonly revisionNo: number
    readonly payload: unknown
    readonly actorId: string
    readonly subjectId: string
    readonly source: EntrySource
    readonly note: string | null
  }[],
) =>
  rows.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .insertInto('EntryRevision')
          .values(
            rows.map(
              (row) =>
                ({
                  id: row.id,
                  tenantId: row.tenantId,
                  entryId: row.entryId,
                  itemId: row.itemId,
                  itemRevisionId: row.itemRevisionId,
                  revisionNo: row.revisionNo,
                  payload: jsonb(row.payload),
                  actorId: row.actorId,
                  subjectId: row.subjectId,
                  source: row.source,
                  note: row.note,
                }) as never,
            ),
          )
          .execute(),
      )

/**
 * New entries, drafts until now, approved on the revision and determination
 * written for them - in the one statement the table requires, since an
 * approved entry without a determination is refused - and marked for their
 * owners' attention. For entries that have exactly the one revision and at
 * most the one determination just written, which is what makes the lookups
 * below unambiguous. Answers how many it moved.
 */
export const approveNewEntries = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(0)
    : db
        .query((k) =>
          k
            .updateTable('Entry')
            .set((eb) => ({
              status: 'approved',
              updatedAt: sql`now()`,
              currentRevisionId: eb
                .selectFrom('EntryRevision as r')
                .select('r.id')
                .whereRef('r.tenantId', '=', 'Entry.tenantId')
                .whereRef('r.entryId', '=', 'Entry.id'),
              // an administrative fact is handed in by being written
              lastSubmittedRevisionId: eb
                .selectFrom('EntryRevision as r')
                .select('r.id')
                .whereRef('r.tenantId', '=', 'Entry.tenantId')
                .whereRef('r.entryId', '=', 'Entry.id'),
              currentRecognitionId: eb
                .selectFrom('EntryRecognition as c')
                .select('c.id')
                .whereRef('c.tenantId', '=', 'Entry.tenantId')
                .whereRef('c.entryId', '=', 'Entry.id'),
              participantAttentionRevision: sql`participant_attention_revision + 1`,
            }))
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...entryIds])
            .where('status', '=', 'draft')
            .executeTakeFirst(),
        )
        .pipe(Effect.map((result) => Number(result.numUpdatedRows)))

export const insertRevisionAttachments = (
  tenantId: string,
  revisionId: string,
  refs: readonly { attachmentId: string; position: number }[],
) =>
  refs.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .insertInto('EntryRevisionAttachment')
          .values(
            refs.map((ref) => ({
              tenantId,
              revisionId,
              attachmentId: ref.attachmentId,
              position: ref.position,
            })),
          )
          .execute(),
      )

/** the attachment relation of one revision, in position order */
export const revisionAttachmentsOf = (tenantId: string, revisionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevisionAttachment')
        .select(['attachmentId', 'position'])
        .where('tenantId', '=', tenantId)
        .where('revisionId', '=', revisionId)
        .orderBy('position')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          attachmentId: String((row as Record<string, unknown>)['attachmentId']),
          position: Number((row as Record<string, unknown>)['position']),
        })),
      ),
    )

/** every attachment any earlier revision of this entry has cited */
export const entryAttachmentHistory = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevisionAttachment')
        .innerJoin('EntryRevision', (join) =>
          join
            .onRef('EntryRevision.tenantId', '=', 'EntryRevisionAttachment.tenantId')
            .onRef('EntryRevision.id', '=', 'EntryRevisionAttachment.revisionId'),
        )
        .select(['EntryRevisionAttachment.attachmentId as attachmentId'])
        .where('EntryRevisionAttachment.tenantId', '=', tenantId)
        .where('EntryRevision.entryId', '=', entryId)
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows) =>
          new Set(rows.map((row) => String((row as Record<string, unknown>)['attachmentId']))),
      ),
    )

export const setEntryState = (input: {
  tenantId: string
  entryId: string
  from: readonly EntryStatus[]
  to: EntryStatus
  currentRevisionId?: string
  currentReviewInstanceId?: string | null
  /**
   * Only while the claim is standing on this round: a compare-and-set on the
   * round pointer beside the one on the status.
   */
  atRound?: string
  /**
   * What the claim now stands recognised as.
   *
   * Set in the SAME statement as the status, never after it: an approved
   * entry without a determination is a state the table refuses, so a second
   * statement would be a moment the database is right to reject.
   */
  currentRecognitionId?: string
  /**
   * The claim is being handed to the institution by this move - submitted,
   * or approved by rule at submission - and the version it now stands on
   * becomes the one everybody but its owner reads. Never passed by a move
   * that only answers a claim already handed in: those leave the version
   * they were handed exactly where it was.
   */
  handedIn?: true
  /**
   * When the time its owner has with it runs out, for a claim sent back.
   *
   * A draft made of one keeps the deadline it was given; every other move
   * ends it, because the claim is no longer with its owner.
   */
  reviseBy?: number | null
}) =>
  db
    .query((k) =>
      k
        .updateTable('Entry')
        .set({
          status: input.to,
          updatedAt: sql`now()`,
          ...(input.currentRevisionId !== undefined
            ? { currentRevisionId: input.currentRevisionId }
            : {}),
          // the version the row stands on after this statement: the one it
          // names, or the one it already had (a SET reads the row as it was)
          ...(input.handedIn === true
            ? {
                lastSubmittedRevisionId:
                  input.currentRevisionId ?? sql<string>`current_revision_id`,
              }
            : {}),
          ...(input.reviseBy !== undefined && input.reviseBy !== null
            ? { reviseBy: instant(input.reviseBy) }
            : input.reviseBy === null || input.to !== 'draft'
              ? { reviseBy: null }
              : {}),
          ...(input.currentReviewInstanceId !== undefined
            ? { currentReviewInstanceId: input.currentReviewInstanceId }
            : {}),
          ...(input.currentRecognitionId !== undefined
            ? { currentRecognitionId: input.currentRecognitionId }
            : {}),
        })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.entryId)
        .where('status', 'in', [...input.from])
        .$if(input.atRound !== undefined, (query) =>
          query.where('currentReviewInstanceId', '=', input.atRound!),
        )
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Serializes work on these attachments across every batch.
 *
 * Entry writes serialize on their batch row, but two batches share no lock,
 * and storage's bind is deliberately idempotent for the owner - so without
 * this, two rounds could each read "staged, never cited" and both bind the
 * same file. Sorted before locking so two requests holding overlapping sets
 * cannot deadlock.
 */
export const lockAttachments = (tenantId: string, attachmentIds: readonly string[]) => {
  const ordered = [...new Set(attachmentIds)].sort()
  return ordered.length === 0
    ? Effect.void
    : db.query((k) =>
        sql`
          select pg_advisory_xact_lock(
            ('x' || substr(md5('assessment:attachment:' || ${tenantId} || ':' || ids.id), 1, 16))::bit(64)::bigint
          )
          from unnest(${sql.val(`{${ordered.join(',')}}`)}::uuid[]) with ordinality as ids(id, ord)
          order by ids.ord
        `.execute(k),
      )
}

/**
 * The entry event a claim gets when its question is withdrawn and takes the
 * open claim along: §32.30 gives a claim cancelled that way no line of its
 * own, so the scorer has to tell it from a claim its owner or the office
 * voided, which keeps one.
 */
export const VOIDED_WITH_ITEM = 'voided-with-item'

/**
 * Something that happened to a claim which no review round explains.
 *
 * Append-only, like every other log here. The reason it exists at all: an
 * approved claim sent back because the question changed has no open round to
 * record that in, and writing it into the rejections would put an
 * administrator's edit into the rejection rate (§32.62).
 */
export const insertEntryEvent = (input: {
  tenantId: string
  entryId: string
  kind: string
  actorId: string | null
  reason?: string | null
  /** the item revision that caused it, when a configuration change did */
  causeRevisionId?: string | null
}) =>
  db.query((k) =>
    k
      .insertInto('EntryEvent')
      .values({
        tenantId: input.tenantId,
        entryId: input.entryId,
        kind: input.kind,
        actorId: input.actorId,
        reason: input.reason ?? null,
        causeRevisionId: input.causeRevisionId ?? null,
      } as never)
      .execute(),
  )

/** the open work a void sweeps: entries of this item still in someone's hands */
export const openEntriesOfItem = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(['id', 'status', 'currentReviewInstanceId'])
        .where('tenantId', '=', tenantId)
        .where('itemId', '=', itemId)
        // needs_revision is open work too: it is sitting in the owner's
        // hands waiting for a new version, and a question that no longer
        // exists must take it along rather than leave a task nobody can
        // finish and nothing can dismiss
        .where('status', 'in', ['draft', 'in_review', 'needs_revision'])
        .orderBy('id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          id: String((row as Record<string, unknown>)['id']),
          status: String((row as Record<string, unknown>)['status']) as EntryStatus,
          currentReviewInstanceId:
            (row as Record<string, unknown>)['currentReviewInstanceId'] == null
              ? null
              : String((row as Record<string, unknown>)['currentReviewInstanceId']),
        })),
      ),
    )

/** one participant's entries in a batch, oldest first, keyset-paged */
export const entriesOfParticipantPage = (input: {
  tenantId: string
  batchId: string
  participantId: string
  /** the claims handed in only, for anybody but their owner (ruling of 2026-09-29) */
  handedInOnly?: boolean
  after?: readonly [string, string] | undefined
  limit: number
}) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('Entry')
        .select(entryColumns)
        .select([epoch('created_at').as('createdMs'), epoch('revise_by').as('reviseMs')])
        .where('tenantId', '=', input.tenantId)
        .where('batchId', '=', input.batchId)
        .where('participantId', '=', input.participantId)
        .$if(input.handedInOnly === true, (narrowed) =>
          narrowed.where('lastSubmittedRevisionId', 'is not', null),
        )
        .orderBy('createdAt')
        .orderBy('id')
        .limit(input.limit)
      if (input.after !== undefined) {
        query = query.where(
          sql<boolean>`(created_at, id) > (${input.after[0]}::timestamptz, ${input.after[1]}::uuid)`,
        )
      }
      return query.execute()
    })
    .pipe(Effect.map((rows) => rows.map((row) => toEntry(row as Record<string, unknown>))))

/** the creation instant as the keyset cursor needs it, exactly as stored */
export const entryCreatedIso = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select([sql<string>`created_at::text`.as('createdIso')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', entryId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? row.createdIso : null)))

/** every revision of one entry, in the order they were written */
export const entryRevisionsOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryRevision')
        .select([
          'id',
          'revisionNo',
          'itemRevisionId',
          'payload',
          'actorId',
          'subjectId',
          'source',
          'note',
        ])
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .orderBy('revisionNo')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): EntryRevisionRow => ({
          id: row.id,
          revisionNo: row.revisionNo,
          itemRevisionId: row.itemRevisionId,
          payload: row.payload,
          actorId: row.actorId,
          subjectId: row.subjectId,
          source: row.source as EntrySource,
          note: row.note,
          createdAt: msOf(row.createdMs),
        })),
      ),
    )

/** the attachment relations of many revisions at once, grouped by revision */
export const attachmentsOfRevisions = (tenantId: string, revisionIds: readonly string[]) =>
  revisionIds.length === 0
    ? Effect.succeed(new Map<string, { attachmentId: string; position: number }[]>())
    : db
        .query((k) =>
          k
            .selectFrom('EntryRevisionAttachment')
            .select(['revisionId', 'attachmentId', 'position'])
            .where('tenantId', '=', tenantId)
            .where('revisionId', 'in', [...revisionIds])
            .orderBy('revisionId')
            .orderBy('position')
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const grouped = new Map<string, { attachmentId: string; position: number }[]>()
            for (const row of rows) {
              const bucket = grouped.get(row.revisionId)
              const item = { attachmentId: row.attachmentId, position: row.position }
              if (bucket === undefined) grouped.set(row.revisionId, [item])
              else bucket.push(item)
            }
            return grouped
          }),
        )

/**
 * The claim's own log, oldest first: what happened to it that no round
 * explains.
 */
export const entryEventsOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('EntryEvent as ee')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'ee.tenantId').onRef('u.id', '=', 'ee.actorId'),
        )
        .select(['ee.kind', 'ee.actorId', 'ee.reason', 'u.displayName as actorName'])
        .select([epoch('ee.created_at').as('createdMs')])
        .where('ee.tenantId', '=', tenantId)
        .where('ee.entryId', '=', entryId)
        .orderBy('ee.createdAt')
        .orderBy('ee.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          kind: row.kind,
          actorId: row.actorId,
          actorName: row.actorName,
          reason: row.reason,
          createdAt: msOf(row.createdMs),
        })),
      ),
    )
