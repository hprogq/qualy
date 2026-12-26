import { Effect } from 'effect'
import { db, epoch, uuids } from '../db/sql.ts'
import type { RecordingAct } from '../round-claims/claims-db.ts'

// What a record of the office is told with beside what it says: why it was
// made, by whom, and in which act.

/** the act a record came of, and where in it */
export interface RecordedIn extends RecordingAct {
  readonly at: number
  readonly byId: string | null
  readonly byName: string | null
  /** how many it recorded */
  readonly many: number
  /** the row of the file */
  readonly rowNo: number | null
}

export interface RecordFacts {
  readonly basis: string | null
  readonly recordedBy: string | null
  readonly recordedById: string | null
  /** null for one recorded alone, before there were acts of several */
  readonly act: RecordedIn | null
}

export const recordFactsOf = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, RecordFacts>())
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .innerJoin('EntryRevision as er', (join) =>
              join
                .onRef('er.tenantId', '=', 'e.tenantId')
                .onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
            )
            .leftJoin('User as who', (join) =>
              join.onRef('who.tenantId', '=', 'er.tenantId').onRef('who.id', '=', 'er.actorId'),
            )
            .leftJoin('EntryRecognition as rec', (join) =>
              join
                .onRef('rec.tenantId', '=', 'e.tenantId')
                .onRef('rec.id', '=', 'e.currentRecognitionId')
                .on('rec.source', '=', 'redetermination'),
            )
            .leftJoin('User as anew', (join) =>
              join
                .onRef('anew.tenantId', '=', 'rec.tenantId')
                .onRef('anew.id', '=', 'rec.createdBy'),
            )
            .leftJoin('AdministrativeRecordOperationRow as opr', (join) =>
              join.onRef('opr.tenantId', '=', 'e.tenantId').onRef('opr.entryId', '=', 'e.id'),
            )
            .leftJoin('AdministrativeRecordOperation as op', (join) =>
              join.onRef('op.tenantId', '=', 'opr.tenantId').onRef('op.id', '=', 'opr.operationId'),
            )
            .leftJoin('AdministrativeEntryImportRow as imr', (join) =>
              join.onRef('imr.tenantId', '=', 'e.tenantId').onRef('imr.entryId', '=', 'e.id'),
            )
            .leftJoin('AdministrativeEntryImport as im', (join) =>
              join.onRef('im.tenantId', '=', 'imr.tenantId').onRef('im.id', '=', 'imr.importId'),
            )
            .select([
              'e.id as entryId',
              'er.note as basis',
              'who.id as recorderId',
              'who.displayName as recorder',
              'rec.id as anewId',
              'anew.id as anewById',
              'anew.displayName as anewName',
              'op.id as operationId',
              'op.recordedCount',
              epoch('op.created_at').as('operationMs'),
              'im.id as importId',
              'im.importedCount',
              epoch('im.created_at').as('importMs'),
              'imr.sourceRowNo as rowNo',
            ])
            .where('e.tenantId', '=', tenantId)
            .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, RecordFacts] => [
                  row.entryId,
                  {
                    basis: row.basis,
                    recordedBy: row.anewId === null ? row.recorder : row.anewName,
                    recordedById: row.anewId === null ? row.recorderId : row.anewById,
                    act:
                      row.operationId !== null
                        ? {
                            by: 'record',
                            id: row.operationId,
                            at: Number(row.operationMs),
                            byId: row.recorderId,
                            byName: row.recorder,
                            many: row.recordedCount ?? 0,
                            rowNo: null,
                          }
                        : row.importId !== null
                          ? {
                              by: 'import',
                              id: row.importId,
                              at: Number(row.importMs),
                              byId: row.recorderId,
                              byName: row.recorder,
                              many: row.importedCount ?? 0,
                              rowNo: row.rowNo,
                            }
                          : null,
                  },
                ]),
              ),
          ),
        )
