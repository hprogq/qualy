import { Effect } from 'effect'
import { sql } from 'kysely'
import { staffReachOver } from '../access/db.ts'
import type { EntryStatus } from '../entry/db.ts'
import { db, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'

// What one bulk administrative act left behind.
//
// Provenance only: the finding, its determination and its basis all live on
// each entry's own revision, and a second copy here would be a second truth
// to keep in step. These answer one question - which facts were one act -
// and the rows are the only answer to it, because the selection that found
// the people is never resolved again (§32.78).

export const insertRecordOperation = (input: {
  tenantId: string
  batchId: string
  itemId: string
  itemRevisionId: string
  targetKind: 'people' | 'organization'
  targetSpec: Record<string, unknown>
  actorId: string
  recordedCount: number
  /** the press this act came of */
  idempotencyKey: string
}) =>
  db
    .query((k) =>
      k
        .insertInto('AdministrativeRecordOperation')
        .values(input as never)
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as Record<string, unknown>)['id'])))

export const insertRecordOperationRows = (
  tenantId: string,
  operationId: string,
  rows: readonly { participantId: string; entryId: string }[],
) =>
  rows.length === 0
    ? Effect.succeed(undefined)
    : db
        .query((k) =>
          k
            .insertInto('AdministrativeRecordOperationRow')
            .values(rows.map((row) => ({ tenantId, operationId, ...row })) as never)
            .execute(),
        )
        .pipe(Effect.asVoid)

export const insertRecordOperationEvent = (input: {
  tenantId: string
  operationId: string
  kind: string
  actorId: string
  reason: string | null
  affectedCount: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('AdministrativeRecordOperationEvent')
        .values(input as never)
        .execute(),
    )
    .pipe(Effect.asVoid)

/**
 * The act a press already became, if it became one.
 *
 * A lost response and a second press is the ordinary way the same act
 * arrives twice, and the round must not end up carrying both sets of
 * findings. Answered with what it became rather than refused, exactly as one
 * upload answers with the import it already became.
 */
export const operationOfPress = (input: {
  tenantId: string
  batchId: string
  idempotencyKey: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeRecordOperation')
        .select(['id', 'recordedCount'])
        .where('tenantId', '=', input.tenantId)
        .where('batchId', '=', input.batchId)
        .where('idempotencyKey', '=', input.idempotencyKey)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : {
              operationId: String((row as Record<string, unknown>)['id']),
              recordedCount: Number((row as Record<string, unknown>)['recordedCount'] ?? 0),
            },
      ),
    )

/** one act, or nothing if this tenant has no such act */
export const operationOf = (tenantId: string, operationId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AdministrativeRecordOperation as o')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'o.tenantId').onRef('u.id', '=', 'o.actorId'),
        )
        .select([
          'o.id',
          'o.batchId',
          'o.itemId',
          'o.itemRevisionId',
          'o.targetKind',
          'o.targetSpec',
          'o.actorId',
          'o.recordedCount',
          // who settled it: the act's own row is the only place this is
          // written, so a detail that leaves it out leaves out the one name
          // an administrative record is read for
          'u.displayName as actorName',
        ])
        .select([sql<string>`o.created_at::text`.as('createdAtText')])
        .where('o.tenantId', '=', tenantId)
        .where('o.id', '=', operationId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : {
              id: String((row as Record<string, unknown>)['id']),
              batchId: String((row as Record<string, unknown>)['batchId']),
              itemId: String((row as Record<string, unknown>)['itemId']),
              itemRevisionId: String((row as Record<string, unknown>)['itemRevisionId']),
              targetKind: String((row as Record<string, unknown>)['targetKind']),
              targetSpec: (row as Record<string, unknown>)['targetSpec'] as Record<string, unknown>,
              actorName:
                (row as Record<string, unknown>)['actorName'] == null
                  ? null
                  : String((row as Record<string, unknown>)['actorName']),
              actorId:
                (row as Record<string, unknown>)['actorId'] == null
                  ? null
                  : String((row as Record<string, unknown>)['actorId']),
              recordedCount: Number((row as Record<string, unknown>)['recordedCount'] ?? 0),
              createdAt: String((row as Record<string, unknown>)['createdAtText']),
            },
      ),
    )

/** one record of the office as taking it back asks about it */
export interface RecordStanding {
  readonly entryId: string
  readonly itemId: string
  readonly participantId: string
  readonly participantUserId: string
  readonly status: EntryStatus
  readonly source: string
  readonly currentReviewInstanceId: string | null
  /** the reader's own authority over the person it is about */
  readonly reached: boolean
}

/** the records of a round, or of one act of it, with whether each is the reader's to take back */
const standing = (
  k: Query,
  tenantId: string,
  reader: { readonly batchId: string; readonly userId: string },
) =>
  k
    .selectFrom('Entry as e')
    .innerJoin('BatchParticipant as p', (join) =>
      join.onRef('p.tenantId', '=', 'e.tenantId').onRef('p.id', '=', 'e.participantId'),
    )
    .select([
      'e.id as entryId',
      'e.itemId',
      'e.participantId',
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
    .where('e.tenantId', '=', tenantId)
    .where('e.batchId', '=', reader.batchId)
    .orderBy('e.participantId')

const standingOf = (
  rows: Awaited<ReturnType<ReturnType<typeof standing>['execute']>>,
): readonly RecordStanding[] =>
  rows.map((row) => ({
    ...row,
    status: row.status as EntryStatus,
    reached: Boolean(row.reached),
  }))

/** these records, whichever of them the round has */
export const recordsStanding = (
  tenantId: string,
  entryIds: readonly string[],
  reader: { readonly batchId: string; readonly userId: string },
) =>
  db
    .query((k) =>
      standing(k, tenantId, reader)
        .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
        .execute(),
    )
    .pipe(Effect.map(standingOf))

/**
 * What this act produced and whether each of it can still be withdrawn.
 *
 * The frozen rows, never the selection that made them (§32.78): resolving
 * the units again would reach people who arrived afterwards and miss people
 * who have since moved away, which is the one failure the rows exist to
 * prevent. `reached` is the reader's own authority over each person, so a
 * withdrawal is judged by who is pressing rather than by who recorded.
 */
export const reversalCandidatesOfOperation = (
  tenantId: string,
  operationId: string,
  reader: { readonly batchId: string; readonly userId: string },
) =>
  db
    .query((k) =>
      standing(k, tenantId, reader)
        .innerJoin('AdministrativeRecordOperationRow as r', (join) =>
          join.onRef('r.tenantId', '=', 'e.tenantId').onRef('r.entryId', '=', 'e.id'),
        )
        .where('r.operationId', '=', operationId)
        .execute(),
    )
    .pipe(Effect.map(standingOf))
