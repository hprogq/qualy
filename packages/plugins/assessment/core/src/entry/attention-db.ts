import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db/sql.ts'
import { type EntryChannel, readEntryChannels } from '../item/channels.ts'

// What waits for whoever filed, and what they have not looked at yet.

/** whether something became of a claim that its owner has not looked at */
const UNREAD = sql<boolean>`participant_attention_revision > participant_seen_revision`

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
 * One more result its owner has not seen (§32.72, §32.120 ④). Called in the
 * same transaction as the change it announces, and only for what became of
 * the claim by somebody else's doing: their own acts never ring their own
 * bell, and what they are asked to do is told by the claim waiting for it,
 * which no look at it ends.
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

/** the same for every claim of theirs at once, by the same rule: what has come by now is seen */
export const markMyEntriesRead = (input: {
  tenantId: string
  batchId: string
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
      .where('participantId', '=', input.participantId)
      .where(UNREAD)
      .execute(),
  )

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
        .where(UNREAD)
        .orderBy('createdAt')
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.id)))

/** how many there are of them in each round this person is or was in; a round with none has no entry */
export const unreadByBatchOf = (input: { tenantId: string; userId: string }) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant as bp')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'bp.tenantId').onRef('e.participantId', '=', 'bp.id'),
        )
        .select((eb) => ['e.batchId', eb.fn.countAll<string>().as('many')])
        .where('bp.tenantId', '=', input.tenantId)
        .where('bp.userId', '=', input.userId)
        .where(UNREAD)
        .groupBy('e.batchId')
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.batchId, Number(row.many)]))))
