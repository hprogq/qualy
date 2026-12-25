import { Effect } from 'effect'
import { type ExpressionBuilder, sql } from 'kysely'
import { db, type Schema, uuids } from '../db/sql.ts'
import { type EntryChannel, readEntryChannels } from '../item/channels.ts'

// What waits for whoever filed, and what they have not looked at yet.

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
 * What a claim reads as where only its status is said: a draft of the
 * revision somebody was given time for is still a claim sent back to them
 * until they hand it in.
 */
const readsAs = (row: { readonly status: string; readonly timed: boolean }) =>
  row.timed && row.status === 'draft' ? 'needs_revision' : row.status

/** whether it was sent back with time that is still running */
const timed = (eb: ExpressionBuilder<{ e: Schema['Entry'] }, 'e'>) =>
  eb('e.reviseBy', 'is not', null).$castTo<boolean>()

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
    ? Effect.succeed([] as { batchId: string; status: string; total: number }[])
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .innerJoin('BatchParticipant as bp', (join) =>
              join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
            )
            .select((eb) => ['e.batchId', 'e.status', timed(eb).as('timed')])
            .select(({ fn }) => fn.countAll<string>().as('total'))
            .where('e.tenantId', '=', input.tenantId)
            .where('e.batchId', 'in', [...input.batchIds])
            .where('bp.userId', '=', input.userId)
            .groupBy((eb) => ['e.batchId', 'e.status', timed(eb)])
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const counted = new Map<string, { batchId: string; status: string; total: number }>()
            for (const row of rows) {
              const status = readsAs(row)
              const key = `${row.batchId}:${status}`
              const held = counted.get(key) ?? { batchId: row.batchId, status, total: 0 }
              held.total += Number(row.total)
              counted.set(key, held)
            }
            return [...counted.values()]
          }),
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
 * item, since a phase may open editing to some questions and not others -
 * unless one of them was sent back with time to put it right (`timed`).
 */
export const unfinishedItemsByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; itemId: string; status: string; timed: boolean }[])
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .innerJoin('BatchParticipant as bp', (join) =>
              join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
            )
            .select((eb) => ['e.batchId', 'e.itemId', 'e.status', timed(eb).as('timed')])
            .distinct()
            .where('e.tenantId', '=', input.tenantId)
            .where('e.batchId', 'in', [...input.batchIds])
            .where('bp.userId', '=', input.userId)
            .where('e.status', 'in', ['draft', 'needs_revision'])
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({
              batchId: row.batchId,
              itemId: row.itemId,
              status: readsAs(row),
              timed: row.timed,
            })),
          ),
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
