import { Effect } from 'effect'
import { expressionBuilder, sql, type Expression } from 'kysely'
import { staffReachOver } from '../access/db.ts'
import type { EntryStatus } from '../entry/db.ts'
import { PARTICIPANT_SOURCES, type HeldEntries } from '../entry/limit.ts'
import { db, epoch, msOf, type Schema } from '../db/sql.ts'

// The reads a bulk administrative act needs, each of them one statement.
//
// A workbook of two thousand rows is two thousand chances to write a loop
// that asks the database once per row. Everything here is shaped the other
// way round: the whole set goes in, the whole answer comes back.

export interface ResolvedImportParticipant {
  readonly businessNo: string
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
}

/**
 * Which of these business numbers name somebody this caller may record on.
 *
 * One statement, and deliberately no way to tell the three refusals apart:
 * a number that names nobody, a number that names somebody excluded from
 * this round, and a number that names somebody outside the caller's reach
 * all come back the same way - absent. Otherwise the import door is a
 * directory of everybody else's students, readable a spreadsheet at a time.
 */
export const resolveImportParticipants = (input: {
  tenantId: string
  batchId: string
  actorId: string
  businessNos: readonly string[]
}) =>
  input.businessNos.length === 0
    ? Effect.succeed([] as readonly ResolvedImportParticipant[])
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant as p')
            .innerJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.userId'),
            )
            .select(['p.id as participantId', 'p.userId', 'u.displayName', 'u.businessNo'])
            .where('p.tenantId', '=', input.tenantId)
            .where('p.batchId', '=', input.batchId)
            .where('p.status', '=', 'active')
            // a deleted person is nobody, whatever number they were given: the
            // number is free for someone else once they are gone, and a
            // roster that still lists them would otherwise answer it twice
            .where('u.deletedAt', 'is', null)
            .where('u.businessNo', 'in', [...input.businessNos])
            .where((eb) =>
              staffReachOver({
                tenantId: input.tenantId,
                batchId: input.batchId,
                userId: input.actorId,
                permissionCode: 'assessment.entry.record',
                anchorNodeId: eb.ref('p.assessmentAnchorNodeId'),
                anchorPath: eb.ref('p.anchorPath'),
              }),
            )
            .orderBy('p.id')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            (rows as unknown as Record<string, unknown>[]).map(
              (row): ResolvedImportParticipant => ({
                businessNo: String(row['businessNo']),
                participantId: String(row['participantId']),
                userId: String(row['userId']),
                displayName: String(row['displayName'] ?? ''),
              }),
            ),
          ),
        )

/**
 * How many effective claims each of these people already has, on a question
 * and in their whole round, the round's split by the door each came in
 * through.
 *
 * One aggregate rather than a count per row, and voided claims are not in
 * it - a withdrawn fact does not hold a place, which is what makes "void
 * and record again" a correction rather than a dead end. A roster row
 * belongs to one round, so the person alone scopes the second count.
 */
export const effectiveEntryCounts = (input: {
  tenantId: string
  itemId: string
  participantIds: readonly string[]
}) =>
  input.participantIds.length === 0
    ? Effect.succeed(new Map<string, HeldEntries>())
    : db
        .query((k) =>
          k
            .selectFrom('Entry')
            .select('participantId')
            .select(({ fn }) => [
              fn.countAll<string>().filterWhere('itemId', '=', input.itemId).as('onItem'),
              fn
                .countAll<string>()
                .filterWhere('source', 'in', [...PARTICIPANT_SOURCES])
                .as('participant'),
              fn
                .countAll<string>()
                .filterWhere('source', 'not in', [...PARTICIPANT_SOURCES])
                .as('administrative'),
            ])
            .where('tenantId', '=', input.tenantId)
            .where('status', '<>', 'voided')
            .where('participantId', 'in', [...input.participantIds])
            .groupBy('participantId')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): [string, HeldEntries] => [
                  row.participantId,
                  {
                    onItem: Number(row.onItem),
                    inRound: {
                      participant: Number(row.participant),
                      administrative: Number(row.administrative),
                    },
                  },
                ]),
              ),
          ),
        )

export interface ImportRow {
  readonly id: string
  readonly tenantId: string
  readonly batchId: string
  readonly itemId: string
  readonly itemRevisionId: string
  readonly sourceAttachmentId: string
  readonly filenameSnapshot: string
  readonly sizeBytes: string
  readonly contentHashAlgorithm: string | null
  readonly contentHash: string | null
  readonly actorId: string | null
  readonly defaultBasis: string | null
  readonly importedCount: number
  readonly createdAt: number
}

/**
 * The import this upload already became, if it became one.
 *
 * Asked under the batch lock, so a second press cannot slip past between the
 * question and the answer. The unique index behind it is the real guarantee;
 * this is what turns the refusal into the first import's own answer, which
 * is what a retry after a lost response is owed.
 */
export const importOfAttachment = (input: { tenantId: string; attachmentId: string }) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeEntryImport')
        .select(['id', 'importedCount', 'batchId', 'itemId'])
        .where('tenantId', '=', input.tenantId)
        .where('sourceAttachmentId', '=', input.attachmentId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : {
              importId: String(row.id),
              importedCount: Number(row.importedCount ?? 0),
              /** where the upload went: an answer for this batch and question only */
              batchId: String(row.batchId),
              itemId: String(row.itemId),
            },
      ),
    )

export const insertImport = (input: {
  tenantId: string
  batchId: string
  itemId: string
  itemRevisionId: string
  sourceAttachmentId: string
  filenameSnapshot: string
  sizeBytes: string
  contentHashAlgorithm: string | null
  contentHash: string | null
  actorId: string
  defaultBasis: string | null
  importedCount: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('AdministrativeEntryImport')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          itemId: input.itemId,
          itemRevisionId: input.itemRevisionId,
          sourceAttachmentId: input.sourceAttachmentId,
          filenameSnapshot: input.filenameSnapshot,
          sizeBytes: input.sizeBytes,
          contentHashAlgorithm: input.contentHashAlgorithm,
          contentHash: input.contentHash,
          actorId: input.actorId,
          defaultBasis: input.defaultBasis,
          importedCount: input.importedCount,
        } as never)
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as Record<string, unknown>)['id'])))

export const insertImportRows = (
  tenantId: string,
  importId: string,
  rows: readonly {
    sourceRowNo: number
    participantId: string
    entryId: string
    businessNoSnapshot: string | null
    displayNameSnapshot: string | null
  }[],
) =>
  rows.length === 0
    ? Effect.succeed(undefined)
    : db
        .query((k) =>
          k
            .insertInto('AdministrativeEntryImportRow')
            .values(rows.map((row) => ({ tenantId, importId, ...row })) as never)
            .execute(),
        )
        .pipe(Effect.asVoid)

export const insertImportEvent = (input: {
  tenantId: string
  importId: string
  kind: string
  actorId: string
  reason: string | null
  affectedCount: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('AdministrativeEntryImportEvent')
        .values(input as never)
        .execute(),
    )
    .pipe(Effect.asVoid)

export const importOf = (tenantId: string, importId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeEntryImport')
        .selectAll()
        .select([epoch('created_at').as('createdMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', importId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toImport(row as Record<string, unknown>) : null)))

const toImport = (row: Record<string, unknown>): ImportRow => ({
  id: String(row['id']),
  tenantId: String(row['tenantId']),
  batchId: String(row['batchId']),
  itemId: String(row['itemId']),
  itemRevisionId: String(row['itemRevisionId']),
  sourceAttachmentId: String(row['sourceAttachmentId']),
  filenameSnapshot: String(row['filenameSnapshot'] ?? ''),
  sizeBytes: String(row['sizeBytes'] ?? '0'),
  contentHashAlgorithm:
    row['contentHashAlgorithm'] == null ? null : String(row['contentHashAlgorithm']),
  contentHash: row['contentHash'] == null ? null : String(row['contentHash']),
  actorId: row['actorId'] == null ? null : String(row['actorId']),
  defaultBasis: row['defaultBasis'] == null ? null : String(row['defaultBasis']),
  importedCount: Number(row['importedCount'] ?? 0),
  createdAt: msOf(row['createdMs']),
})

/**
 * Whether this reader reaches every person an import names, as a predicate on
 * the import aliased `i`.
 *
 * An import is the round's record - the office decided these facts, and the
 * person who uploaded the file is its provenance, not its owner - so who may
 * look back on it is who may record in the round, not who made it. But the
 * file itself is a list of people, and a reader whose reach covers part of the
 * round must not read the rest of the list through it: the rows and the
 * original workbook ask this, and a reversal asks it of every fact it would
 * withdraw. A participant later excluded from the round is still someone
 * the import named: the reach is over the frozen anchor, not the roster's
 * present state, because history does not change when a roster does.
 */
const reachesEveryoneIn = (
  input: { tenantId: string; batchId: string; userId: string },
  /** the import, wherever the query aliased it */
  imported: { readonly tenantId: Expression<string>; readonly id: Expression<string> },
) => {
  const eb = expressionBuilder<Schema>()
  return eb.not(
    eb.exists(
      eb
        .selectFrom('AdministrativeEntryImportRow as r')
        .innerJoin('BatchParticipant as p', (join) =>
          join.onRef('p.tenantId', '=', 'r.tenantId').onRef('p.id', '=', 'r.participantId'),
        )
        .select('r.id')
        .where('r.tenantId', '=', imported.tenantId)
        .where('r.importId', '=', imported.id)
        .where((row) =>
          row.not(
            staffReachOver({
              tenantId: input.tenantId,
              batchId: input.batchId,
              userId: input.userId,
              permissionCode: 'assessment.entry.record',
              anchorNodeId: row.ref('p.assessmentAnchorNodeId'),
              anchorPath: row.ref('p.anchorPath'),
            }),
          ),
        ),
    ),
  )
}

/** the reach rule above, for one import */
export const importReachable = (input: {
  tenantId: string
  batchId: string
  importId: string
  userId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeEntryImport as i')
        .select(sql<number>`1`.as('one'))
        .where('i.tenantId', '=', input.tenantId)
        .where('i.id', '=', input.importId)
        .where((eb) =>
          reachesEveryoneIn(input, { tenantId: eb.ref('i.tenantId'), id: eb.ref('i.id') }),
        )
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export interface ImportDetailRow extends ImportRow {
  readonly itemTitle: string
  readonly itemRevisionNo: number
  readonly actorName: string | null
}

/** one import with the names a reader recognises it by */
export const importDetailOf = (tenantId: string, importId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeEntryImport as i')
        .innerJoin('AssessmentItem as it', (join) =>
          join.onRef('it.tenantId', '=', 'i.tenantId').onRef('it.id', '=', 'i.itemId'),
        )
        .innerJoin('AssessmentItemRevision as v', (join) =>
          join.onRef('v.tenantId', '=', 'i.tenantId').onRef('v.id', '=', 'i.itemRevisionId'),
        )
        .leftJoin('User as a', (join) =>
          join.onRef('a.tenantId', '=', 'i.tenantId').onRef('a.id', '=', 'i.actorId'),
        )
        .selectAll('i')
        .select([
          'it.title as itemTitle',
          'v.revisionNo as itemRevisionNo',
          'a.displayName as actorName',
        ])
        .select([epoch('i.created_at').as('createdMs')])
        .where('i.tenantId', '=', tenantId)
        .where('i.id', '=', importId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): ImportDetailRow | null => {
        if (row === undefined) return null
        const raw = row as Record<string, unknown>
        return {
          ...toImport(raw),
          itemTitle: String(raw['itemTitle'] ?? ''),
          itemRevisionNo: Number(raw['itemRevisionNo'] ?? 0),
          actorName: raw['actorName'] == null ? null : String(raw['actorName']),
        }
      }),
    )

/**
 * Every fact one import created, with what a withdrawal needs to know about
 * each - and nothing found by participant and question. A fact recorded
 * again by hand after one of these was withdrawn is a different entry, and
 * reaching it through "the current claim for this person" would unmake a
 * correction.
 */
export const reversalCandidatesOf = (
  tenantId: string,
  importId: string,
  /** whose reach each person is judged against, for the withdrawal that reader would make */
  reader: { batchId: string; userId: string },
) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeEntryImportRow as r')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'r.tenantId').onRef('e.id', '=', 'r.entryId'),
        )
        .innerJoin('BatchParticipant as p', (join) =>
          join.onRef('p.tenantId', '=', 'r.tenantId').onRef('p.id', '=', 'r.participantId'),
        )
        .select([
          'r.sourceRowNo',
          'r.entryId',
          'r.participantId',
          'p.userId as participantUserId',
          'e.status',
          'e.source',
          'e.currentReviewInstanceId',
        ])
        .select((eb) =>
          staffReachOver({
            tenantId,
            batchId: reader.batchId,
            userId: reader.userId,
            permissionCode: 'assessment.entry.record',
            anchorNodeId: eb.ref('p.assessmentAnchorNodeId'),
            anchorPath: eb.ref('p.anchorPath'),
          }).as('reached'),
        )
        .where('r.tenantId', '=', tenantId)
        .where('r.importId', '=', importId)
        .orderBy('r.sourceRowNo')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        (rows as unknown as Record<string, unknown>[]).map((row) => ({
          rowNo: Number(row['sourceRowNo'] ?? 0),
          entryId: String(row['entryId']),
          participantId: String(row['participantId']),
          participantUserId: String(row['participantUserId']),
          status: String(row['status']) as EntryStatus,
          source: String(row['source']),
          currentReviewInstanceId:
            row['currentReviewInstanceId'] == null ? null : String(row['currentReviewInstanceId']),
          reached: Boolean(row['reached']),
        })),
      ),
    )
