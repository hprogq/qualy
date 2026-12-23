import { pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { Effect } from 'effect'
import {
  sql,
  type Expression,
  type ExpressionBuilder,
  type InferResult,
  type SelectQueryBuilder,
} from 'kysely'
import { readEntryChannels, type EntryChannel } from '../item/channels.ts'
import { heldThroughOpenAsk, mayActOn } from '../review/db.ts'
import { db, staffReachOver, type Schema } from '../server/db.ts'
import { PARTICIPANT_SOURCES, type HeldEntries, type HeldInRound } from './limit.ts'

// The entry rows and everything the resource policy needs to know about the
// people around them. Same conventions as the neighbouring modules: epoch
// milliseconds out, jsonb parsed, no floats.

/** an instant as the ISO text the wire carries, on the server's own clock */
const isoUtc = (instant: Expression<Date | null>) =>
  sql<string>`to_char(${instant} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

/** a text path as the ltree column it is written to */
const ltree = (path: string | null) => sql<string | null>`${path}::ltree`

/** a bound list of ids as the uuid[] = any() compares against */
const uuids = (ids: readonly string[]) => sql<string[]>`${[...ids]}::uuid[]`

const epoch = (column: string) =>
  sql<number | null>`(extract(epoch from ${sql.ref(column)}) * 1000)::float8`

const msOf = (value: unknown): number =>
  value instanceof Date ? value.getTime() : Number(value ?? 0)

const jsonb = <T = Record<string, unknown>>(value: unknown) =>
  sql<T>`${JSON.stringify(value)}::jsonb`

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
  createdAt: msOf(row['createdMs']),
})

export const entryOf = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(entryColumns)
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', entryId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toEntry(row as Record<string, unknown>) : null)))

/**
 * Entries one participant holds on one item and in their whole round, voided
 * ones excepted, the round's split by the door each came in through. A roster
 * row belongs to one round, so the participant alone scopes the second count.
 */
export const heldEntriesOf = (tenantId: string, itemId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(({ fn }) => [
          fn.countAll<string>().filterWhere('itemId', '=', itemId).as('onItem'),
          fn
            .countAll<string>()
            .filterWhere('source', 'in', [...PARTICIPANT_SOURCES])
            .as('participant'),
          fn
            .countAll<string>()
            .filterWhere('source', 'not in', [...PARTICIPANT_SOURCES])
            .as('administrative'),
        ])
        .where('tenantId', '=', tenantId)
        .where('participantId', '=', participantId)
        .where('status', '<>', 'voided')
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.map((row): HeldEntries => ({
        onItem: Number(row.onItem),
        inRound: {
          participant: Number(row.participant),
          administrative: Number(row.administrative),
        },
      })),
    )

/** the round half of `heldEntriesOf` alone, for a reader asking about no one question */
export const heldInRoundOf = (tenantId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select(({ fn }) => [
          fn
            .countAll<string>()
            .filterWhere('source', 'in', [...PARTICIPANT_SOURCES])
            .as('participant'),
          fn
            .countAll<string>()
            .filterWhere('source', 'not in', [...PARTICIPANT_SOURCES])
            .as('administrative'),
        ])
        .where('tenantId', '=', tenantId)
        .where('participantId', '=', participantId)
        .where('status', '<>', 'voided')
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.map((row): HeldInRound => ({
        participant: Number(row.participant),
        administrative: Number(row.administrative),
      })),
    )

/**
 * What decides whether the owner may get on with work already begun on each
 * named question, besides the phase: whether it is still asked, whether its
 * current version asks participants to file, and what kind of question it
 * is. One read for every question a reader's card names, not one per
 * question.
 */
export const ownerWorkFactsOf = (tenantId: string, batchId: string, itemIds: readonly string[]) =>
  itemIds.length === 0
    ? Effect.succeed(new Map<string, OwnerWorkFacts>())
    : db
        .query((k) =>
          k
            .selectFrom('AssessmentItem as i')
            .leftJoin('AssessmentItemRevision as r', (join) =>
              join.onRef('r.tenantId', '=', 'i.tenantId').onRef('r.id', '=', 'i.currentRevisionId'),
            )
            .select(['i.id', 'i.itemType', 'i.status', 'r.id as revisionId', 'r.entryChannels'])
            .where('i.tenantId', '=', tenantId)
            .where('i.batchId', '=', batchId)
            .where('i.id', 'in', [...itemIds])
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, OwnerWorkFacts] => [
                  row.id,
                  {
                    itemType: row.itemType,
                    active: row.status === 'active',
                    // no current version is a question nobody can file into yet
                    entryChannels:
                      row.revisionId == null ? null : readEntryChannels(row.entryChannels),
                  },
                ]),
              ),
          ),
        )

export interface OwnerWorkFacts {
  readonly itemType: string
  readonly active: boolean
  /** the doors the current version opens; null when it has none yet */
  readonly entryChannels: readonly EntryChannel[] | null
}

/** every question currently being asked, for the filing gates to answer per item */
export const activeItemIdsOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .select(['id'])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'active')
        .orderBy('sortOrder')
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.id)))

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

/**
 * One more external fact its owner has not seen (§32.72). Called in the
 * same transaction as the change it announces, and only for changes made
 * TO the participant - their own acts never ring their own bell.
 */
export const bumpParticipantAttention = (tenantId: string, entryId: string) =>
  db.query((k) =>
    k
      .updateTable('Entry')
      .set({ participantAttentionRevision: sql`participant_attention_revision + 1` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', entryId)
      .execute(),
  )

/**
 * The owner has read one of their claims.
 *
 * Seen is read through a subquery rather than off the row being written, and
 * that is the whole of it. `set seen = attention` reads the column from the
 * row the statement is updating, and the database runs read committed: a
 * bump that commits while this waits on that row's lock makes the statement
 * re-evaluate against the NEW row, so it assigned the very attention it was
 * racing and the participant was never told (measured, on the dialect: with
 * the plain form seen came back equal to the bumped value).
 *
 * The subquery scans the table again, which keeps the statement's own
 * snapshot, so what is marked seen is what was there when the reader asked.
 * A bump that lands in the meantime stays ahead and rings, which is the
 * direction to be wrong in.
 *
 * Only the reader's own row is touched: an id that names somebody else's
 * claim, or none, updates nothing.
 */
export const markMyEntryRead = (input: {
  tenantId: string
  batchId: string
  entryId: string
  participantId: string
}) =>
  db.query((k) =>
    k
      .updateTable('Entry')
      .set((eb) => ({
        participantSeenRevision: eb
          .selectFrom('Entry as snapshot')
          .select('snapshot.participantAttentionRevision')
          .whereRef('snapshot.id', '=', 'Entry.id'),
      }))
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where('id', '=', input.entryId)
      .where('participantId', '=', input.participantId)
      .execute(),
  )

/**
 * What this reader has filed in each of these rounds, counted by status.
 *
 * By the person rather than by a membership id: the caller is asking about
 * several rounds at once and holds a different membership in each, so the
 * join finds them. One row per round and status; a round the reader has
 * filed nothing in has no row at all, which is how the caller tells "not
 * filing here" from "filing here with nothing outstanding".
 */
export const entryCountsByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; status: string; total: string }[])
    : db.query((k) =>
        k
          .selectFrom('Entry as e')
          .innerJoin('BatchParticipant as bp', (join) =>
            join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
          )
          .select(['e.batchId', 'e.status'])
          .select(({ fn }) => fn.countAll<string>().as('total'))
          .where('e.tenantId', '=', input.tenantId)
          .where('e.batchId', 'in', [...input.batchIds])
          .where('bp.userId', '=', input.userId)
          .groupBy(['e.batchId', 'e.status'])
          .execute(),
      )

/**
 * How many of this user's filings per round a reviewer has paused to ask
 * them for more, by the same test `myActionRowsOf` lists them under: the ask
 * is open and its round is still waiting on it. Such a filing is waiting on
 * its author, not on the reviewers.
 *
 * Counted per status, because the status is not always in_review: an
 * appeal leaves the claim standing approved or rejected while its round
 * runs (§32.21), and an ask on that round is still the author's to answer.
 */
export const openAskCountsByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; status: string; total: string }[])
    : db.query((k) =>
        k
          .selectFrom('ReviewSupplementRequest as sr')
          .innerJoin('ReviewInstance as ri', (join) =>
            join
              .onRef('ri.tenantId', '=', 'sr.tenantId')
              .onRef('ri.id', '=', 'sr.reviewInstanceId'),
          )
          .innerJoin('Entry as e', (join) =>
            join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
          )
          .innerJoin('BatchParticipant as bp', (join) =>
            join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
          )
          .select(['e.batchId', 'e.status'])
          .select(({ fn }) => fn.count<string>('e.id').distinct().as('total'))
          .where('sr.tenantId', '=', input.tenantId)
          .where('e.batchId', 'in', [...input.batchIds])
          .where('bp.userId', '=', input.userId)
          .where('sr.status', '=', 'open')
          .where('ri.state', '=', 'awaiting_supplement')
          .groupBy(['e.batchId', 'e.status'])
          .execute(),
      )

/**
 * How many of this user's settled filings per round are being reconsidered
 * right now: an appeal or a reopened round running on a claim that keeps
 * its approval or refusal meanwhile (§32.21). Their outcome is out of the
 * author's hands until the round ends, so they are neither a refusal to act
 * on nor a settled result. A round waiting on its author is counted by the
 * asks instead, and left out here.
 */
export const reconsideredCountsByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; status: string; total: string }[])
    : db.query((k) =>
        k
          .selectFrom('ReviewInstance as ri')
          .innerJoin('Entry as e', (join) =>
            join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
          )
          .innerJoin('BatchParticipant as bp', (join) =>
            join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
          )
          .select(['e.batchId', 'e.status'])
          .select(({ fn }) => fn.count<string>('e.id').distinct().as('total'))
          .where('ri.tenantId', '=', input.tenantId)
          .where('e.batchId', 'in', [...input.batchIds])
          .where('bp.userId', '=', input.userId)
          .where('e.status', 'in', ['approved', 'rejected'])
          .where('ri.state', 'in', ['active', 'blocked'])
          .groupBy(['e.batchId', 'e.status'])
          .execute(),
      )

/**
 * The questions this user holds a draft or a claim sent back on, per round
 * and status: whether they can get on with them is a question asked item by
 * item, since a phase may open editing to some questions and not others.
 */
export const unfinishedItemsByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; itemId: string; status: string }[])
    : db.query((k) =>
        k
          .selectFrom('Entry as e')
          .innerJoin('BatchParticipant as bp', (join) =>
            join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
          )
          .select(['e.batchId', 'e.itemId', 'e.status'])
          .distinct()
          .where('e.tenantId', '=', input.tenantId)
          .where('e.batchId', 'in', [...input.batchIds])
          .where('bp.userId', '=', input.userId)
          .where('e.status', 'in', ['draft', 'needs_revision'])
          .execute(),
      )

/**
 * Which of these rounds this user takes part in at all.
 *
 * Asked apart from the counts above because nought filings and no place on
 * the roster are different answers: the first is a participant who has not
 * started, the second is somebody the round is not about. Counting cannot
 * tell them apart, and the card says a different line for each.
 */
export const participatingBatchIdsOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as string[])
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant')
            .select('batchId')
            .distinct()
            .where('tenantId', '=', input.tenantId)
            .where('batchId', 'in', [...input.batchIds])
            .where('userId', '=', input.userId)
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map((row) => row.batchId)))

/** the claims holding something their owner has not read yet, oldest first */
export const unreadEntryIdsOf = (input: {
  tenantId: string
  batchId: string
  participantId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select('id')
        .where('tenantId', '=', input.tenantId)
        .where('batchId', '=', input.batchId)
        .where('participantId', '=', input.participantId)
        .where(sql<boolean>`participant_attention_revision > participant_seen_revision`)
        .orderBy('createdAt')
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.id)))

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
 * Moves a claim's round pointer from one round to another, and nothing else.
 *
 * Compare-and-set on the pointer, never on the status: the claim under a
 * round may read `in_review` (a first round) or keep the approval or refusal
 * it already had (a round reconsidering one, §32.21), and which of those it
 * is is not this write's business. `false` means the claim was not standing
 * on `from`.
 */
export const repointReviewRound = (input: {
  tenantId: string
  entryId: string
  from: string
  to: string | null
}) =>
  db
    .query((k) =>
      k
        .updateTable('Entry')
        .set({ currentReviewInstanceId: input.to, updatedAt: sql`now()` })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.entryId)
        .where('currentReviewInstanceId', '=', input.from)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export interface ParticipantAnchor {
  id: string
  userId: string
  status: 'active' | 'excluded'
  anchorNodeId: string
  anchorPath: string
  anchorLineage: readonly { nodeId: string; nodeTypeId: string }[]
}

export const participantOf = (tenantId: string, batchId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select(['id', 'userId', 'status', 'assessmentAnchorNodeId', 'anchorLineage'])
        .select([sql<string>`anchor_path::text`.as('anchorPathText')])
        .where('tenantId', '=', tenantId)
        // the batch is part of the identity: the same person holds a row per
        // round, and a row from another round must read as nothing here
        // rather than travel on to the foreign key
        .where('batchId', '=', batchId)
        .where('id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row
          ? ({
              id: String((row as Record<string, unknown>)['id']),
              userId: String((row as Record<string, unknown>)['userId']),
              status: String((row as Record<string, unknown>)['status']) as 'active' | 'excluded',
              anchorNodeId: String((row as Record<string, unknown>)['assessmentAnchorNodeId']),
              anchorPath: String((row as Record<string, unknown>)['anchorPathText']),
              anchorLineage: ((row as Record<string, unknown>)['anchorLineage'] ?? []) as readonly {
                nodeId: string
                nodeTypeId: string
              }[],
            } satisfies ParticipantAnchor)
          : null,
      ),
    )

/**
 * How much of one participant a member of staff reads once they may open
 * them: the whole account and every claim handed in, or the account alone
 * (ruling of 2026-09-29: listing somebody's claims with no task in hand
 * takes a reading power, and recording is a writing one - the office's own
 * records are read where they are made, on the record page).
 */
export type AccountReading = 'whole' | 'account'

/**
 * Whether this member of staff may act on this participant, with the whole
 * of the M1 authority arithmetic plus the half M1 could not ask: scope.
 *
 * What the assignment still carries, intersected with what this batch
 * accepted, minus what it took back - and now also: the assignment's anchor
 * covers the participant's frozen anchor (self = the very node, subtree =
 * the frozen path under the grant node's live path, tenant role = anywhere),
 * and the grant's resource, if it names one, is this batch. Holding
 * entry.record over college A says nothing about a participant frozen under
 * college B.
 */
export const staffReachesParticipant = (input: {
  tenantId: string
  batchId: string
  userId: string
  /** several read as any one of them covering the participant */
  permissionCode: string | readonly string[]
  participant: ParticipantAnchor
}) =>
  db
    .query((k) =>
      k
        .selectNoFrom((eb) =>
          staffReachOver({
            tenantId: input.tenantId,
            batchId: input.batchId,
            userId: input.userId,
            permissionCode: input.permissionCode,
            anchorNodeId: eb.val(input.participant.anchorNodeId),
            anchorPath: eb.val(input.participant.anchorPath),
          }).as('reaches'),
        )
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Boolean(row.reaches)))

/** the live path of a frozen node, or null when the node no longer exists */
export const nodePathOf = (tenantId: string, nodeId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select((eb) => [eb.cast<string>('path', 'text').as('pathText')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', nodeId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? String((row as Record<string, unknown>)['pathText']) : null)))

/**
 * Where a round standing at one step is recorded: the step's unit and that
 * unit's live path, or neither at a vacancy.
 *
 * A vacant step - a `nearestRole` nobody holds anywhere on the lineage - has
 * no unit to name and is still a place a round stands, blocked for want of
 * an assignee (ADR 0007). Refusing to enter it left the judge below able
 * only to approve, a sitting with any dissent unable ever to conclude, and a
 * participant told the submission could not be reviewed at all. Null only
 * when the step names a unit whose path is gone, which is data a write must
 * not build on.
 */
export const standingPlace = (tenantId: string, stage: { readonly nodeId: string | null }) =>
  Effect.gen(function* () {
    const nodeId = stage.nodeId
    if (nodeId === null) return { nodeId: null as string | null, nodePath: null as string | null }
    const nodePath = yield* nodePathOf(tenantId, nodeId)
    return nodePath === null ? null : { nodeId, nodePath }
  })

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

/** the last word said against a claim, when it is waiting on its owner */
export interface RefusalRow {
  entryId: string
  kind: string
  /** the label picked off the batch's list, when the act took one */
  reason: string | null
  comment: string | null
  /** what the reviewer would write instead, for the owner to apply by hand */
  suggestedPayload: unknown
  actorName: string | null
  at: number
}

/**
 * Why a claim came back, for the person it came back to.
 *
 * Two different acts leave a claim in their hands and they are recorded in
 * two different places: a reviewer's rejection is an event of the round that
 * judged it, and an administrator sending it back because the question
 * changed is an event of the claim itself (§32.62), with no round at all.
 * A screen that showed only the first would leave the second as a status
 * word with no explanation anywhere near it.
 *
 * `distinct on` is how postgres says "the latest per claim" without a window
 * function and a wrapping select. The common table's columns are named apart
 * from ReviewEvent's properties where the entity naming would rename them
 * (docs/notes/kysely.md).
 */
export const latestRefusalOf = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, RefusalRow>())
    : db
        .query((k) =>
          k
            .with('said', (q) =>
              q
                .selectFrom('ReviewEvent as re')
                .innerJoin('ReviewInstance as ri', (join) =>
                  join
                    .onRef('ri.tenantId', '=', 're.tenantId')
                    .onRef('ri.id', '=', 're.reviewInstanceId'),
                )
                .leftJoin('User as u', (join) =>
                  join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
                )
                .select([
                  'ri.entryId as entryId',
                  're.kind as kind',
                  're.reason as reason',
                  're.comment as comment',
                  're.suggestedPayload as suggestion',
                  'u.displayName as actorName',
                  're.createdAt as saidAt',
                ])
                .where('re.tenantId', '=', tenantId)
                .where((eb) => eb('ri.entryId', '=', eb.fn.any(uuids(entryIds))))
                .where('re.kind', '=', 'rejected')
                .unionAll(
                  q
                    .selectFrom('EntryEvent as ee')
                    .leftJoin('User as u', (join) =>
                      join.onRef('u.tenantId', '=', 'ee.tenantId').onRef('u.id', '=', 'ee.actorId'),
                    )
                    .select([
                      'ee.entryId as entryId',
                      'ee.kind as kind',
                      'ee.reason as reason',
                      sql<string | null>`null::text`.as('comment'),
                      sql<Record<string, unknown> | null>`null::jsonb`.as('suggestion'),
                      'u.displayName as actorName',
                      'ee.createdAt as saidAt',
                    ])
                    .where('ee.tenantId', '=', tenantId)
                    .where((eb) => eb('ee.entryId', '=', eb.fn.any(uuids(entryIds))))
                    .where('ee.kind', 'in', ['revision-required', 'returned-for-revision']),
                ),
            )
            .selectFrom('said')
            .distinctOn('said.entryId')
            .select([
              'said.entryId',
              'said.kind',
              'said.reason',
              'said.comment',
              'said.suggestion',
              'said.actorName',
              epoch('said.saidAt').as('atMs'),
            ])
            .orderBy('said.entryId')
            .orderBy('said.saidAt', 'desc')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, RefusalRow] => [
                  String(row.entryId),
                  {
                    entryId: String(row.entryId),
                    kind: String(row.kind),
                    reason: row.reason,
                    comment: row.comment,
                    suggestedPayload: row.suggestion ?? null,
                    actorName: row.actorName,
                    at: Number(row.atMs ?? 0),
                  },
                ]),
              ),
          ),
        )

export const nextRoundNo = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select((eb) => eb(eb.fn.coalesce(eb.fn.max('roundNo'), eb.lit(0)), '+', 1).as('next'))
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.next)))

/**
 * Whether a round of this claim is still running.
 *
 * Not `entries.current_review_instance_id`: that keeps pointing at the last
 * round after it ends, which is what lets a reader find the decision. Open
 * means the round row says so, the same two states the partial unique index
 * counts.
 */
export const hasOpenRound = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .where('state', 'in', ['active', 'blocked', 'awaiting_supplement'])
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertReviewInstance = (input: {
  tenantId: string
  entryId: string
  revisionId: string
  roundNo: number
  /**
   * Why this round exists: 'initial' is a submission, 'appeal' is its
   * participant contesting a conclusion, 'reopen' is staff contesting one on
   * the participant's behalf, 'reroute' a round moved onto a newer policy.
   */
  origin?: 'initial' | 'appeal' | 'reopen' | 'reroute'
  initiator?: 'participant' | 'staff'
  /** the round this one replaced, when a policy change opened it */
  supersedesInstanceId?: string | null
  /** the decision being contested, when this round is an appeal */
  appealedInstanceId?: string | null
  /** or the determination it contests, when no round produced that one */
  appealedRecognitionId?: string | null
  /** or the revocation it contests, which wrote no determination to name */
  appealedEventId?: string | null
  /** where this round may be ended; frozen when it opens (§32.63) */
  /** which version of the question's review policy this round walks */
  policyRevisionId: string
  /**
   * And which version of its recognition contract it determines under.
   *
   * The same revision as the policy today. It is its own column because the
   * two answer different questions - by what procedure, and against what
   * contract - and a round frozen against one must not silently start
   * determining against another.
   */
  recognitionRevisionId: string
  /** both routes, resolved and frozen for the whole round */
  effectivePolicy: unknown
  route: 'normal' | 'escalation'
  stageId: string
  roleIds: readonly string[]
  /** where the round stands, or nothing when its step resolved to no unit */
  nodeId: string | null
  nodePath: string | null
  state: 'active' | 'blocked'
  /** why nobody can act, when arriving blocked */
  blockedReason?: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('ReviewInstance')
        .values({
          tenantId: input.tenantId,
          entryId: input.entryId,
          revisionId: input.revisionId,
          roundNo: input.roundNo,
          origin: input.origin ?? 'initial',
          initiator: input.initiator ?? 'participant',
          supersedesInstanceId: input.supersedesInstanceId ?? null,
          appealedInstanceId: input.appealedInstanceId ?? null,
          appealedRecognitionId: input.appealedRecognitionId ?? null,
          appealedEventId: input.appealedEventId ?? null,
          policyRevisionId: input.policyRevisionId,
          recognitionRevisionId: input.recognitionRevisionId,
          effectivePolicy: jsonb(input.effectivePolicy),
          currentRoute: input.route,
          currentStageId: input.stageId,
          state: input.state,
          blockedReason: input.state === 'blocked' ? (input.blockedReason ?? 'no-assignee') : null,
          currentRoleIds: uuids(input.roleIds),
          currentNodeId: input.nodeId,
          currentNodePath: ltree(input.nodePath),
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String(row.id)))

/**
 * Moves an open round to the step it just entered, whether that came of an
 * approval carrying it onward or of an escalation handing it to the other route.
 * Conditional on the round still standing where the caller read it, so two
 * decisions on one round cannot both advance it.
 */
export const advanceReviewInstance = (input: {
  tenantId: string
  instanceId: string
  fromRoute: 'normal' | 'escalation'
  fromStageId: string
  toRoute: 'normal' | 'escalation'
  toStageId: string
  roleIds: readonly string[]
  /** where the round stands, or nothing when its step resolved to no unit */
  nodeId: string | null
  nodePath: string | null
  state: 'active' | 'blocked'
  /** why nobody can act at the step being entered, when arriving blocked */
  blockedReason?: string | null
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewInstance')
        .set({
          currentRoute: input.toRoute,
          currentStageId: input.toStageId,
          currentRoleIds: uuids(input.roleIds),
          currentNodeId: input.nodeId,
          currentNodePath: ltree(input.nodePath),
          state: input.state,
          blockedReason: input.state === 'blocked' ? (input.blockedReason ?? 'no-assignee') : null,
        })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.instanceId)
        .where('state', 'in', ['active', 'blocked'])
        .where('currentRoute', '=', input.fromRoute)
        .where('currentStageId', '=', input.fromStageId)
        .returning('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.length > 0))

/**
 * Ends the open round, if it is still open; the loser of a race writes
 * nothing.
 *
 * Open means `active`, `blocked` or `awaiting_supplement`. Blocked is a
 * round waiting for somebody to be appointed to the level it stands at,
 * awaiting_supplement one that paused itself to ask the person who filed for
 * more backing - running states, not conclusions - and the partial unique
 * index that admits one open round per entry counts all three. Ending only
 * `active` rounds left every blocked one unendable: the person who filed it
 * could not withdraw it, and nobody could be appointed to release it either,
 * so the claim was stuck for good. An open supplement request dies with
 * its round - answering already required the round to still be waiting -
 * but "dies" has to be WRITTEN: the row is history, and a row still
 * reading `open` shows a live ask on a round that no longer exists.
 * `superseded` on purpose, distinct from `cancelled`: the reviewer taking
 * their ask back and the round being ended over the asker's head are
 * different facts to an auditor.
 */
export const cancelReviewInstance = (input: {
  tenantId: string
  instanceId: string
  outcome: string
}) =>
  db
    .query((k) =>
      // one statement, two writes: the round closes, and whatever sitting it
      // still held dissolves with it - a panel left open on a closed round
      // would go on admitting voters to nothing
      sql<{ id: string }>`
        with closed as (
          update review_instances
          set state = 'completed', outcome = ${input.outcome}, completed_at = now(),
              blocked_reason = null
          where tenant_id = ${input.tenantId} and id = ${input.instanceId}
            and state in ('active', 'blocked', 'awaiting_supplement')
          returning id
        ), dissolved as (
          update review_panels p
          set state = 'superseded', closed_at = now()
          from closed
          where p.tenant_id = ${input.tenantId}
            and p.review_instance_id = closed.id
            and p.state = 'open'
        ), asked as (
          update review_supplement_requests r
          set status = 'superseded', cancelled_at = now()
          from closed
          where r.tenant_id = ${input.tenantId}
            and r.review_instance_id = closed.id
            and r.status = 'open'
        )
        select id from closed
      `.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows.length > 0))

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

export const insertReviewEvent = (input: {
  tenantId: string
  reviewInstanceId: string
  kind: string
  actorId: string | null
  /** where the round was standing; omitted for events that belong to the round */
  route?: 'normal' | 'escalation' | null
  stageId?: string | null
  /** the configured label the actor picked, copied verbatim */
  reason?: string | null
  comment?: string | null
  suggestedPayload?: unknown
  /** what this word determined, when it determined anything */
  recognitionPayload?: unknown
  recognitionReason?: string | null
  recognitionHash?: string | null
}) =>
  db
    .query((k) =>
      k
        .insertInto('ReviewEvent')
        .values({
          tenantId: input.tenantId,
          reviewInstanceId: input.reviewInstanceId,
          kind: input.kind,
          actorId: input.actorId,
          route: input.route ?? null,
          stageId: input.stageId ?? null,
          reason: input.reason ?? null,
          comment: input.comment ?? null,
          ...(input.suggestedPayload !== undefined
            ? { suggestedPayload: jsonb(input.suggestedPayload) }
            : {}),
          ...(input.recognitionPayload !== undefined
            ? {
                recognitionPayload: jsonb(input.recognitionPayload),
                recognitionReason: input.recognitionReason ?? null,
                recognitionHash: input.recognitionHash ?? null,
              }
            : {}),
        } as never)
        // the id, because a determination cites the word that made it
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String(row.id)))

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
        .select([epoch('created_at').as('createdMs')])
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

export interface EntryRoundRow {
  id: string
  roundNo: number
  state: string
  outcome: string | null
  revisionId: string
  /** how the round began: initial, appeal, reroute, reopen */
  origin: string
  supersedesInstanceId: string | null
  appealedInstanceId: string | null
  /** the determination contested, where the appeal named one instead of a round */
  appealedRecognitionId: string | null
  /** the revocation contested, where the conclusion was one */
  appealedEventId: string | null
  createdAt: number
  completedAt: number | null
}

/** every review round this entry has been through, oldest first */
export const roundsOfEntry = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance')
        .select([
          'id',
          'state',
          'outcome',
          'roundNo',
          'revisionId',
          'origin',
          'supersedesInstanceId',
          'appealedInstanceId',
          'appealedRecognitionId',
          'appealedEventId',
        ])
        .select([epoch('created_at').as('createdMs'), epoch('completed_at').as('completedMs')])
        .where('tenantId', '=', tenantId)
        .where('entryId', '=', entryId)
        .orderBy('roundNo')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): EntryRoundRow => ({
          id: row.id,
          roundNo: row.roundNo,
          state: row.state,
          outcome: row.outcome,
          revisionId: row.revisionId,
          origin: row.origin,
          supersedesInstanceId: row.supersedesInstanceId,
          appealedInstanceId: row.appealedInstanceId,
          appealedRecognitionId: row.appealedRecognitionId,
          appealedEventId: row.appealedEventId,
          createdAt: msOf(row.createdMs),
          completedAt: row.completedMs == null ? null : msOf(row.completedMs),
        })),
      ),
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

/** the events of many rounds at once, grouped by round, oldest first */
export const eventsOfRounds = (tenantId: string, instanceIds: readonly string[]) =>
  instanceIds.length === 0
    ? Effect.succeed(
        new Map<
          string,
          {
            id: string
            kind: string
            actorId: string | null
            actorName: string | null
            reason: string | null
            comment: string | null
            suggestedPayload: unknown
            createdAt: number
          }[]
        >(),
      )
    : db
        .query((k) =>
          k
            .selectFrom('ReviewEvent as re')
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
            )
            .select([
              're.id',
              're.reviewInstanceId',
              're.kind',
              're.actorId',
              're.reason',
              're.comment',
              're.suggestedPayload',
              'u.displayName as actorName',
            ])
            .select([epoch('re.created_at').as('createdMs')])
            .where('re.tenantId', '=', tenantId)
            .where('re.reviewInstanceId', 'in', [...instanceIds])
            .orderBy('re.createdAt')
            .orderBy('re.id')
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const grouped = new Map<
              string,
              {
                id: string
                kind: string
                actorId: string | null
                actorName: string | null
                reason: string | null
                comment: string | null
                suggestedPayload: unknown
                createdAt: number
              }[]
            >()
            for (const row of rows) {
              const event = {
                id: row.id,
                kind: row.kind,
                actorId: row.actorId,
                actorName: row.actorName,
                reason: row.reason,
                comment: row.comment,
                suggestedPayload: row.suggestedPayload ?? null,
                createdAt: msOf(row.createdMs),
              }
              const bucket = grouped.get(row.reviewInstanceId)
              if (bucket === undefined) grouped.set(row.reviewInstanceId, [event])
              else bucket.push(event)
            }
            return grouped
          }),
        )

// ---------------------------------------------------------------------------
// The participant's own story (§32.72): what needs their hand now, and what
// has happened to their claims lately. Read models over the append-only
// facts - revisions, events, rounds, asks - never a second table of them.

export interface MyActionRow {
  kind: 'supplement' | 'revision'
  entryId: string
  itemId: string
  itemTitle: string
  at: string
  atMs: number
  who: string | null
  /** whose act it is, so a veiled reader can be told it without the name (§32.85) */
  whoId: string | null
  summary: string | null
}

/** the open asks and the return-for-revision marks standing against this participant */
export const myActionRowsOf = (input: {
  tenantId: string
  batchId: string
  participantId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementRequest as sr')
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 'sr.tenantId').onRef('ri.id', '=', 'sr.reviewInstanceId'),
        )
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.requestedBy'),
        )
        .select((eb) => [
          eb.val<'supplement' | 'revision'>('supplement').as('kind'),
          'e.id as entryId',
          'e.itemId as itemId',
          'i.title as itemTitle',
          isoUtc(eb.ref('sr.createdAt')).as('at'),
          epoch('sr.created_at').as('atMs'),
          'u.displayName as who',
          eb.ref('sr.requestedBy').$castTo<string | null>().as('whoId'),
          eb.ref('sr.instructions').$castTo<string | null>().as('summary'),
        ])
        .where('sr.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('e.participantId', '=', input.participantId)
        .where('sr.status', '=', 'open')
        .where('ri.state', '=', 'awaiting_supplement')
        .unionAll(
          k
            .selectFrom('Entry as e')
            .innerJoin('AssessmentItem as i', (join) =>
              join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
            )
            // the latest return for revision standing against the claim
            .leftJoinLateral(
              (q) =>
                q
                  .selectFrom('EntryEvent as ee')
                  .select(['ee.createdAt', 'ee.reason', 'ee.actorId'])
                  .whereRef('ee.tenantId', '=', 'e.tenantId')
                  .whereRef('ee.entryId', '=', 'e.id')
                  .where('ee.kind', '=', 'revision-required')
                  .orderBy('ee.createdAt', 'desc')
                  .limit(1)
                  .as('ev'),
              (join) => join.onTrue(),
            )
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'e.tenantId').onRef('u.id', '=', 'ev.actorId'),
            )
            .select((eb) => [
              eb.val<'supplement' | 'revision'>('revision').as('kind'),
              'e.id as entryId',
              'e.itemId as itemId',
              'i.title as itemTitle',
              isoUtc(eb.ref('ev.createdAt')).as('at'),
              sql<number | null>`(extract(epoch from ${eb.ref('ev.createdAt')}) * 1000)::float8`.as(
                'atMs',
              ),
              'u.displayName as who',
              'ev.actorId as whoId',
              'ev.reason as summary',
            ])
            .where('e.tenantId', '=', input.tenantId)
            .where('e.batchId', '=', input.batchId)
            .where('e.participantId', '=', input.participantId)
            .where('e.status', '=', 'needs_revision'),
        )
        .orderBy('atMs', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): MyActionRow => ({
          kind: row.kind,
          entryId: row.entryId,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          at: row.at,
          atMs: Number(row.atMs),
          who: row.who,
          whoId: row.whoId,
          summary: row.summary,
        })),
      ),
    )

export interface UserActivityRow {
  id: string
  source: string
  perspective: 'participant' | 'reviewer'
  kind: string
  entryId: string
  itemId: string
  itemTitle: string
  subjectName: string | null
  instanceId: string | null
  /** whose act the row tells, so a veiled reader loses the name with it (§32.85) */
  actorId: string | null
  actorName: string | null
  reason: string | null
  comment: string | null
  at: string
  atMs: number
  /**
   * the same instant the keyset needs it: exactly as stored. `at` is the
   * wire's millisecond rendering, and comparing a truncated value against
   * a microsecond column drops every row that falls in the gap after the
   * page's last one - siblings written in one transaction included.
   */
  cursorAt: string
}

/**
 * What happened around one user in one batch, newest first, in business
 * words (§32.73). Two perspectives, both the user's own: the story of
 * their claims as a participant, and the acts they personally performed
 * as a reviewer - never the shared queue's traffic, and never raw event
 * kinds. Terminal verdicts come from the rounds themselves on the
 * participant side; on the reviewer side an approval is terminal only if
 * it completed its round. Rows about the user's own claims never appear
 * on the reviewer side, so one act is never told twice. Keyset over
 * (at, source, id): a timestamp alone drops rows sharing an instant.
 */
/** what a page of activity rows needs to say which claim each one is */
export const entrySummaryRowsOf = (
  tenantId: string,
  entryIds: readonly string[],
  version: 'current' | 'submitted',
) =>
  entryIds.length === 0
    ? Effect.succeed(
        [] as readonly {
          entryId: string
          formConfig: unknown
          displayConfig: unknown
          payload: unknown
        }[],
      )
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .innerJoin('EntryRevision as er', (join) =>
              join
                .onRef('er.tenantId', '=', 'e.tenantId')
                .onRef(
                  'er.id',
                  '=',
                  version === 'current' ? 'e.currentRevisionId' : 'e.lastSubmittedRevisionId',
                ),
            )
            .innerJoin('AssessmentItemRevision as ir', (join) =>
              join
                .onRef('ir.tenantId', '=', 'er.tenantId')
                .onRef('ir.id', '=', 'er.itemRevisionId'),
            )
            .select(['e.id as entryId', 'ir.formConfig', 'ir.displayConfig', 'er.payload'])
            .where('e.tenantId', '=', tenantId)
            .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({
              entryId: String(row.entryId),
              formConfig: row.formConfig as unknown,
              displayConfig: row.displayConfig as unknown,
              payload: row.payload as unknown,
            })),
          ),
        )

/** the joins a reviewer's activity branch reads its round through */
type ReviewedRow = ExpressionBuilder<
  Schema & {
    ri: Schema['ReviewInstance']
    er: Schema['EntryRevision']
    bp: Schema['BatchParticipant']
  },
  'ri' | 'er' | 'bp'
>

export const userActivityPage = (input: {
  tenantId: string
  batchId: string
  userId: string
  /** the reader's membership row, when they have one */
  participantId: string | null
  perspectives: readonly ('participant' | 'reviewer')[]
  page: number
  limit: number
}) => {
  const participantId = input.participantId
  const asParticipant = input.perspectives.includes('participant') && participantId !== null
  const asReviewer = input.perspectives.includes('reviewer')
  if (!asParticipant && !asReviewer)
    return Effect.succeed({
      items: [] as readonly UserActivityRow[],
      total: 0,
      page: 1,
      pageSize: input.limit,
      version: '0:0:0',
    })
  return db
    .query(async (k) => {
      // Every branch says the same fourteen things, in the same order. The
      // names stay apart from the source tables' property names (claimId,
      // questionId, byId, sortAt): the entity naming reads the union as its
      // first table's entity and would rewrite an outer reference spelled
      // like one of its properties (docs/notes/kysely.md).
      const noUuid = () => sql<string | null>`null::uuid`
      const noText = () => sql<string | null>`null::text`
      const said = (word: string) => sql<string | null>`${word}::text`

      // The participant's own claims in this round: the claim and its question.
      const ownClaims = () =>
        k
          .selectFrom('Entry as m')
          .innerJoin('AssessmentItem as i', (join) =>
            join.onRef('i.tenantId', '=', 'm.tenantId').onRef('i.id', '=', 'm.itemId'),
          )
          .where('m.tenantId', '=', input.tenantId)
          .where('m.batchId', '=', input.batchId)
          .where('m.participantId', '=', participantId ?? '')
      // Rounds of this round's claims filed by somebody other than the reader.
      const othersRounds = () =>
        k
          .selectFrom('ReviewInstance as ri')
          .innerJoin('EntryRevision as er', (join) =>
            join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
          )
          .innerJoin('Entry as e', (join) =>
            join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
          )
          .innerJoin('AssessmentItem as i', (join) =>
            join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
          )
          .innerJoin('BatchParticipant as bp', (join) =>
            join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
          )
          .innerJoin('User as su', (join) =>
            join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
          )
          .where('ri.tenantId', '=', input.tenantId)
          .where('e.batchId', '=', input.batchId)
          .where('bp.userId', 'is distinct from', input.userId)

      // The way back in, decided here rather than guessed by the browser
      // (§32.74): a round is this reader's to open only while it is live and
      // the read rule would admit them - the same predicate the queue uses.
      // A finished round yields a plain, unlinked line. The open-ask rule
      // (§32.70) narrows this the same way the round's own reader does:
      // while a round waits for material it belongs to whoever asked, so a
      // colleague handed a link here would have been refused at the door.
      const openDoor = (eb: ReviewedRow) =>
        eb
          .case()
          .when(
            eb.and([
              eb('ri.state', 'in', ['active', 'blocked', 'awaiting_supplement']),
              heldThroughOpenAsk({
                tenantId: eb.ref('ri.tenantId'),
                instanceId: eb.ref('ri.id'),
                state: eb.ref('ri.state'),
                userId: eb.val(input.userId),
              }),
              mayActOn({
                tenantId: eb.val(input.tenantId),
                batchId: eb.val(input.batchId),
                nodeId: eb.ref('ri.currentNodeId'),
                roleIds: eb.ref('ri.currentRoleIds'),
                userId: eb.val(input.userId),
                subjectUserId: eb.ref('bp.userId'),
                actorId: eb.ref('er.actorId'),
                instanceId: eb.ref('ri.id'),
                route: eb.ref('ri.currentRoute'),
              }),
            ]),
          )
          .then(eb.ref('ri.id').$castTo<string | null>())
          .else(noUuid())
          .end()

      const participantBranches = () => [
        ownClaims()
          .innerJoin('EntryRevision as er', (join) =>
            join.onRef('er.tenantId', '=', 'm.tenantId').onRef('er.entryId', '=', 'm.id'),
          )
          .select((eb) => [
            'er.id as id',
            said('revision').as('source'),
            said('participant').as('perspective'),
            eb
              .case()
              .when('er.revisionNo', '=', 1)
              .then(said('entry-created'))
              .else(said('entry-revised'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('er.createdAt').$castTo<Date | null>().as('sortAt'),
          ]),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewEvent as re', (join) =>
            join
              .onRef('re.tenantId', '=', 'ri.tenantId')
              .onRef('re.reviewInstanceId', '=', 'ri.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 're.tenantId').onRef('u.id', '=', 're.actorId'),
          )
          .select((eb) => [
            're.id as id',
            said('review-event').as('source'),
            said('participant').as('perspective'),
            eb
              .case('re.kind')
              .when('submitted')
              .then(said('entry-submitted'))
              .when('appealed')
              .then(said('appeal-filed'))
              .when('reopened')
              .then(said('review-reopened'))
              .when('escalated')
              .then(said('review-escalated'))
              .when('cancelled-item-voided')
              .then(said('entry-voided-with-item'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('re.actorId').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            're.reason as reason',
            're.comment as comment',
            eb.ref('re.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('re.kind', 'in', [
            'submitted',
            'appealed',
            'reopened',
            'escalated',
            'cancelled-item-voided',
          ]),
        ownClaims()
          .innerJoin('EntryEvent as ee', (join) =>
            join.onRef('ee.tenantId', '=', 'm.tenantId').onRef('ee.entryId', '=', 'm.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'ee.tenantId').onRef('u.id', '=', 'ee.actorId'),
          )
          .select((eb) => [
            'ee.id as id',
            said('entry-event').as('source'),
            said('participant').as('perspective'),
            eb
              .case('ee.kind')
              .when('withdrawn-by-submitter')
              .then(said('entry-withdrawn'))
              .when('abandoned-by-submitter')
              .then(said('entry-abandoned'))
              .when('voided-by-staff')
              .then(said('entry-voided'))
              .when('revision-required')
              .then(said('revision-required'))
              .when('auto-approved')
              .then(said('review-approved'))
              .when('voided-with-item')
              .then(said('entry-voided-with-item'))
              .when('recognition-corrected')
              .then(said('recognition-corrected'))
              .when('approval-revoked')
              .then(said('approval-revoked'))
              .when('rejection-overturned')
              .then(said('rejection-overturned'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('ee.actorId').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            'ee.reason as reason',
            noText().as('comment'),
            eb.ref('ee.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('ee.kind', 'in', [
            'withdrawn-by-submitter',
            'abandoned-by-submitter',
            'voided-by-staff',
            'revision-required',
            'auto-approved',
            'voided-with-item',
            'recognition-corrected',
            'approval-revoked',
            'rejection-overturned',
          ]),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          // the word that ended the round, with whoever said it
          .leftJoinLateral(
            (q) =>
              q
                .selectFrom('ReviewEvent as re2')
                .leftJoin('User as u', (join) =>
                  join.onRef('u.tenantId', '=', 're2.tenantId').onRef('u.id', '=', 're2.actorId'),
                )
                .select([
                  're2.actorId',
                  'u.displayName as speakerName',
                  're2.reason',
                  're2.comment',
                ])
                .whereRef('re2.tenantId', '=', 'ri.tenantId')
                .whereRef('re2.reviewInstanceId', '=', 'ri.id')
                .whereRef('re2.kind', '=', 'ri.outcome')
                .orderBy('re2.createdAt', 'desc')
                .limit(1)
                .as('said'),
            (join) => join.onTrue(),
          )
          .select((eb) => [
            'ri.id as id',
            said('verdict').as('source'),
            said('participant').as('perspective'),
            eb
              .case('ri.outcome')
              .when('approved')
              .then(said('review-approved'))
              .else(said('review-rejected'))
              .end()
              .as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('said.actorId').$castTo<string | null>().as('byId'),
            'said.speakerName as actorName',
            'said.reason as reason',
            'said.comment as comment',
            eb.ref('ri.completedAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('ri.state', '=', 'completed')
          .where('ri.outcome', 'in', ['approved', 'rejected'])
          .where('ri.completedAt', 'is not', null),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.requestedBy'),
          )
          .select((eb) => [
            'sr.id as id',
            said('supp-req').as('source'),
            said('participant').as('perspective'),
            said('supplement-requested').as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('sr.requestedBy').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            noText().as('reason'),
            eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
            eb.ref('sr.createdAt').$castTo<Date | null>().as('sortAt'),
          ]),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('supp-ans').as('source'),
            said('participant').as('perspective'),
            said('supplement-submitted').as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.answeredAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.answeredAt', 'is not', null),
        ownClaims()
          .innerJoin('ReviewInstance as ri', (join) =>
            join.onRef('ri.tenantId', '=', 'm.tenantId').onRef('ri.entryId', '=', 'm.id'),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .leftJoin('User as u', (join) =>
            join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.cancelledBy'),
          )
          .select((eb) => [
            'sr.id as id',
            said('supp-cxl').as('source'),
            said('participant').as('perspective'),
            said('supplement-cancelled').as('kind'),
            'm.id as claimId',
            'm.itemId as questionId',
            'i.title as itemTitle',
            noText().as('subjectName'),
            noUuid().as('instanceId'),
            eb.ref('sr.cancelledBy').$castTo<string | null>().as('byId'),
            'u.displayName as actorName',
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.cancelledAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.status', '=', 'cancelled')
          .where('sr.cancelledAt', 'is not', null),
      ]

      const reviewerBranches = () => [
        othersRounds()
          .innerJoin('ReviewEvent as re', (join) =>
            join
              .onRef('re.tenantId', '=', 'ri.tenantId')
              .onRef('re.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            're.id as id',
            said('r-event').as('source'),
            said('reviewer').as('perspective'),
            eb
              .case('re.kind')
              .when('approved')
              .then(
                // the last approval of a round that ended approved is the
                // verdict; any earlier one handed the round on
                eb
                  .case()
                  .when(
                    eb.and([
                      eb('ri.state', '=', 'completed'),
                      eb('ri.outcome', '=', 'approved'),
                      eb.not(
                        eb.exists(
                          eb
                            .selectFrom('ReviewEvent as re2')
                            .select('re2.id')
                            .whereRef('re2.tenantId', '=', 're.tenantId')
                            .whereRef('re2.reviewInstanceId', '=', 're.reviewInstanceId')
                            .where('re2.kind', '=', 'approved')
                            .where((later) =>
                              later(
                                later.refTuple('re2.createdAt', 're2.id'),
                                '>',
                                later.refTuple('re.createdAt', 're.id'),
                              ),
                            ),
                        ),
                      ),
                    ]),
                  )
                  .then(said('review-approved'))
                  .else(said('review-stage-approved'))
                  .end(),
              )
              .when('rejected')
              .then(said('review-rejected'))
              .when('escalated')
              .then(said('review-escalated'))
              .when('opinion-rejected')
              .then(said('review-opinion-rejected'))
              // a middle step of the escalation route agreeing: the round
              // went on, the same as a confirmation that hands it on
              .when('opinion-approved')
              .then(said('review-stage-approved'))
              .end()
              .as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            're.reason as reason',
            're.comment as comment',
            eb.ref('re.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('re.actorId', '=', input.userId)
          .where('re.kind', 'in', [
            'approved',
            'rejected',
            'escalated',
            'opinion-approved',
            'opinion-rejected',
          ]),
        othersRounds()
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('r-supp-req').as('source'),
            said('reviewer').as('perspective'),
            said('supplement-requested').as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
            eb.ref('sr.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.requestedBy', '=', input.userId),
        othersRounds()
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('r-supp-cxl').as('source'),
            said('reviewer').as('perspective'),
            said('supplement-cancelled').as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.cancelledAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.cancelledBy', '=', input.userId)
          .where('sr.status', '=', 'cancelled')
          .where('sr.cancelledAt', 'is not', null),
        othersRounds()
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'ri.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'ri.id'),
          )
          .select((eb) => [
            'sr.id as id',
            said('r-supp-ans').as('source'),
            said('reviewer').as('perspective'),
            said('supplement-answered').as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            noText().as('reason'),
            noText().as('comment'),
            eb.ref('sr.answeredAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('sr.requestedBy', '=', input.userId)
          .where('sr.answeredAt', 'is not', null),
        othersRounds()
          .innerJoin('ReviewPanel as pnl', (join) =>
            join
              .onRef('pnl.tenantId', '=', 'ri.tenantId')
              .onRef('pnl.reviewInstanceId', '=', 'ri.id'),
          )
          .innerJoin('ReviewVote as v', (join) =>
            join.onRef('v.tenantId', '=', 'pnl.tenantId').onRef('v.panelId', '=', 'pnl.id'),
          )
          .select((eb) => [
            'v.id as id',
            said('r-vote').as('source'),
            said('reviewer').as('perspective'),
            eb
              .case('v.decision')
              .when('approve')
              .then(said('review-vote-approved'))
              .else(said('review-vote-rejected'))
              .end()
              .as('kind'),
            'e.id as claimId',
            'e.itemId as questionId',
            'i.title as itemTitle',
            eb.ref('su.displayName').$castTo<string | null>().as('subjectName'),
            openDoor(eb).as('instanceId'),
            noUuid().as('byId'),
            noText().as('actorName'),
            'v.reason as reason',
            'v.comment as comment',
            eb.ref('v.createdAt').$castTo<Date | null>().as('sortAt'),
          ])
          .where('v.voterUserId', '=', input.userId),
      ]

      // One line type for every branch, read off the first rather than
      // restated; the constraint holds each branch's columns to it.
      type Line = InferResult<ReturnType<typeof participantBranches>[0]>[number]
      // any for the tables: the branches join different ones, and only their
      // output is shared
      type AnyLine = SelectQueryBuilder<any, any, Line>
      const asLine = <B extends AnyLine>(branch: B): AnyLine => branch
      const [first, ...rest] = [
        ...(asParticipant ? participantBranches() : []),
        ...(asReviewer ? reviewerBranches() : []),
      ].map(asLine)
      let union = first!
      for (const branch of rest) union = union.unionAll(branch)
      const activity = () =>
        k.selectFrom(union.as('activity')).where('activity.kind', 'is not', null)
      // A bounded, order-independent fingerprint of the authorized rows,
      // including their ordering and the fields projected by this query.
      // Two seeded 64-bit
      // hashes make accidental collisions negligible without materializing
      // the entire timeline in memory. The surrounding repeatable-read
      // transaction gives the fingerprint and page the same snapshot.
      const counted = await activity()
        .select((eb) => [
          eb.fn.countAll<string>().as('total'),
          sql<string>`coalesce(sum(hashtextextended(to_jsonb(activity)::text, 0)::numeric), 0)::text`.as(
            'fingerprint',
          ),
          sql<string>`coalesce(sum(hashtextextended(to_jsonb(activity)::text, 1)::numeric), 0)::text`.as(
            'fingerprint2',
          ),
        ])
        .executeTakeFirstOrThrow()
      const total = Number(counted.total)
      const window = pageWindow(input.page, input.limit, total)
      const rows = await activity()
        .select((eb) => [
          'activity.id',
          'activity.source',
          'activity.perspective',
          'activity.kind',
          'activity.claimId',
          'activity.questionId',
          'activity.itemTitle',
          'activity.subjectName',
          'activity.instanceId',
          'activity.byId',
          'activity.actorName',
          'activity.reason',
          'activity.comment',
          isoUtc(eb.ref('activity.sortAt')).as('at'),
          sql<number>`(extract(epoch from ${eb.ref('activity.sortAt')}) * 1000)::float8`.as('atMs'),
          eb.cast<string>('activity.sortAt', 'text').as('cursorAt'),
        ])
        .orderBy('activity.sortAt', 'desc')
        .orderBy('activity.source', 'desc')
        .orderBy('activity.id', 'desc')
        .limit(input.limit)
        .offset(window.offset)
        .execute()
      return {
        rows,
        total,
        page: window.page,
        pageSize: input.limit,
        version: `${total}:${counted.fingerprint}:${counted.fingerprint2}`,
      }
    })
    .pipe(
      Effect.map(({ rows, ...pagination }) => ({
        ...pagination,
        items: rows.map((row): UserActivityRow => ({
          id: row.id,
          source: String(row.source),
          perspective: row.perspective as UserActivityRow['perspective'],
          kind: String(row.kind),
          entryId: row.claimId,
          itemId: row.questionId,
          itemTitle: row.itemTitle,
          subjectName: row.subjectName,
          instanceId: row.instanceId,
          actorId: row.byId,
          actorName: row.actorName,
          reason: row.reason,
          comment: row.comment,
          at: row.at,
          atMs: row.atMs,
          cursorAt: row.cursorAt,
        })),
      })),
      (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
    )
}

/** one row of the administrative record book, as its list needs it */
export interface AdministrativeEntryRow {
  readonly entryId: string
  readonly status: EntryStatus
  readonly source: 'record' | 'import'
  readonly createdAt: number
  /** the creation instant as postgres prints it, microseconds included */
  readonly participantId: string
  readonly participantUserId: string
  readonly participantName: string
  readonly participantBusinessNo: string | null
  readonly itemId: string
  readonly itemTitle: string
  readonly revisionId: string
  readonly itemRevisionId: string
  readonly payload: Record<string, unknown>
  readonly note: string | null
  readonly actorId: string
  readonly actorName: string | null
  readonly recordedAt: number
  /** the import it arrived in, when it arrived in one */
  readonly importId: string | null
  /** the bulk act it was settled by, when it was settled by one */
  readonly operationId: string | null
}

/**
 * What the institution has recorded in this round, newest first.
 *
 * Its own read rather than a filter bolted onto the general entry list: the
 * question is "what has been decided here", and the answer is a book of
 * facts with the person, the question and who signed each one - none of
 * which the claim-centred view carries. Only `record` and `import` are ever
 * in it; a participant's own filing is not an administrative act.
 *
 * Newest first, because this is a log of what was done rather than a roster
 * to be walked to the end.
 */
export const listAdministrativeEntriesPage = (input: {
  tenantId: string
  batchId: string
  q?: string | undefined
  entryId?: string | undefined
  itemId?: string | undefined
  source?: 'record' | 'import' | undefined
  status?: EntryStatus | undefined
  orgNodeIds?: readonly string[] | undefined
  orgScope?: 'self' | 'subtree' | undefined
  /** the reader's own recording reach, when they are not the roster's administrator */
  reach?: { userId: string; permissionCode: string } | undefined
  page?: number
  limit: number
}) =>
  db
    .query(async (k) => {
      let query = k
        .selectFrom('Entry as e')
        .innerJoin('EntryRevision as v', (join) =>
          join.onRef('v.tenantId', '=', 'e.tenantId').onRef('v.id', '=', 'e.currentRevisionId'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
        )
        .innerJoin('BatchParticipant as p', (join) =>
          join.onRef('p.tenantId', '=', 'e.tenantId').onRef('p.id', '=', 'e.participantId'),
        )
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.userId'),
        )
        .leftJoin('User as a', (join) =>
          join.onRef('a.tenantId', '=', 'v.tenantId').onRef('a.id', '=', 'v.actorId'),
        )
        // at most one: a fact comes from one row of one file
        .leftJoin('AdministrativeEntryImportRow as ir', (join) =>
          join.onRef('ir.tenantId', '=', 'e.tenantId').onRef('ir.entryId', '=', 'e.id'),
        )
        // and at most one act, for a fact settled on a group at once
        .leftJoin('AdministrativeRecordOperationRow as ar', (join) =>
          join.onRef('ar.tenantId', '=', 'e.tenantId').onRef('ar.entryId', '=', 'e.id'),
        )
        .select([
          'e.id as entryId',
          'e.status',
          'e.source',
          'ir.importId',
          'ar.operationId',
          'e.participantId',
          'e.itemId',
          'p.userId as participantUserId',
          'u.displayName as participantName',
          'u.businessNo as participantBusinessNo',
          'i.title as itemTitle',
          'v.id as revisionId',
          'v.itemRevisionId',
          'v.payload',
          'v.note',
          'v.actorId',
          'a.displayName as actorName',
        ])
        .select([epoch('e.created_at').as('createdMs'), epoch('v.created_at').as('recordedMs')])
        .where('e.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        // the book is what the institution wrote, never what a participant filed
        .where('e.source', 'in', ['record', 'import'])
      if (input.entryId !== undefined) query = query.where('e.id', '=', input.entryId)
      if (input.itemId !== undefined) query = query.where('e.itemId', '=', input.itemId)
      if (input.source !== undefined) query = query.where('e.source', '=', input.source)
      if (input.status !== undefined) query = query.where('e.status', '=', input.status)
      if (input.q !== undefined && input.q.trim() !== '') {
        const needle = `%${input.q
          .trim()
          .replaceAll('\\', '\\\\')
          .replaceAll('%', '\\%')
          .replaceAll('_', '\\_')}%`
        query = query.where(
          sql<boolean>`(u.display_name ilike ${needle} or u.business_no ilike ${needle})`,
        )
      }
      if (input.reach !== undefined) {
        const reach = input.reach
        query = query.where((eb) =>
          staffReachOver({
            tenantId: input.tenantId,
            batchId: input.batchId,
            userId: reach.userId,
            permissionCode: reach.permissionCode,
            anchorNodeId: eb.ref('p.assessmentAnchorNodeId'),
            anchorPath: eb.ref('p.anchorPath'),
          }),
        )
      }
      if (input.orgNodeIds !== undefined && input.orgNodeIds.length > 0) {
        const orgNodeIds = input.orgNodeIds
        query = query.where((eb) =>
          eb.exists(
            eb
              .selectFrom('OrgNode as scope')
              .select('scope.id')
              .whereRef('scope.tenantId', '=', 'p.tenantId')
              .where('scope.id', '=', eb.fn.any(uuids(orgNodeIds)))
              .where((q) =>
                input.orgScope === 'self'
                  ? q('p.assessmentAnchorNodeId', '=', q.ref('scope.id'))
                  : // ltree containment, PostgreSQL's own operator
                    sql<boolean>`${q.ref('p.anchorPath')} <@ ${q.ref('scope.path')}`,
              ),
          ),
        )
      }
      const counted = await query
        .clearSelect()
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .executeTakeFirstOrThrow()
      const total = Number(counted.count)
      const window = pageWindow(input.page ?? 1, input.limit, total)
      const items = await query
        .orderBy(sql`e.created_at desc`)
        .orderBy(sql`e.id desc`)
        .limit(input.limit)
        .offset(window.offset)
        .execute()
      return { items, total, page: window.page, pageSize: input.limit }
    })
    .pipe(
      Effect.map(({ items, ...pagination }) => ({
        ...pagination,
        items: (items as unknown as Record<string, unknown>[]).map(
          (row): AdministrativeEntryRow => ({
            entryId: String(row['entryId']),
            status: String(row['status']) as EntryStatus,
            source: String(row['source']) as 'record' | 'import',
            createdAt: msOf(row['createdMs']),
            participantId: String(row['participantId']),
            participantUserId: String(row['participantUserId']),
            participantName: String(row['participantName'] ?? ''),
            participantBusinessNo:
              row['participantBusinessNo'] == null ? null : String(row['participantBusinessNo']),
            itemId: String(row['itemId']),
            itemTitle: String(row['itemTitle'] ?? ''),
            revisionId: String(row['revisionId']),
            itemRevisionId: String(row['itemRevisionId']),
            payload: (row['payload'] ?? {}) as Record<string, unknown>,
            note: row['note'] == null ? null : String(row['note']),
            actorId: String(row['actorId']),
            actorName: row['actorName'] == null ? null : String(row['actorName']),
            recordedAt: msOf(row['recordedMs']),
            importId: row['importId'] == null ? null : String(row['importId']),
            operationId: row['operationId'] == null ? null : String(row['operationId']),
          }),
        ),
      })),
      (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
    )
