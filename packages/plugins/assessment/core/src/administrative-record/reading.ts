import { Effect } from 'effect'
import { readQueryCursor } from '@qualy/api-kit'
import { BadRequest, cursorUnusable } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { AdministrativeRecordNotFound } from '../errors.ts'
import { itemOf } from '../item/db.ts'
import {
  eventsOfOperation,
  operationOf,
  operationRowsPage,
  operationsOfBatchPage,
  standingOfOperations,
} from './db.ts'
import { recordDb } from './judging.ts'
import {
  ACT_ROWS_PAGE,
  actRowsCursor,
  actRowsFingerprint,
  type AdministrativeRecordDeps,
} from './model.ts'

// The records there were, and what became of each person in them.

export interface RecordReading {
  /** the acts of one round, newest first, with what each comes to now */
  readonly listAdministrativeRecords: (
    tenantId: string,
    batchId: string,
    filter: { page?: number; limit: number },
    as: Principal,
  ) => Effect.Effect<
    {
      items: readonly {
        id: string
        itemId: string
        itemTitle: string
        targetKind: string
        targetSpec: Record<string, unknown>
        recordedCount: number
        voidedCount: number
        actorName: string | null
        createdAt: string
      }[]
      total: number
      page: number
      pageSize: number
    },
    AccessDenied
  >
  /** one act, what it came to, and what has been done to it */
  readonly getAdministrativeRecord: (
    tenantId: string,
    operationId: string,
    as: Principal,
    /** where the list of people resumes; an act may name thousands */
    rowsCursor?: string,
  ) => Effect.Effect<
    {
      id: string
      batchId: string
      itemId: string
      itemTitle: string
      itemRevisionId: string
      targetKind: string
      targetSpec: Record<string, unknown>
      actorId: string | null
      actorName: string | null
      recordedCount: number
      voidedCount: number
      createdAt: string
      rowsNextCursor: string | null
      rows: readonly {
        entryId: string
        participantId: string
        displayName: string
        businessNo: string | null
        status: string
      }[]
      events: readonly {
        id: string
        kind: string
        reason: string | null
        affectedCount: number
        actorName: string | null
        createdAt: string
      }[]
    },
    AdministrativeRecordNotFound | BadRequest
  >
}

export const makeRecordReading = (deps: AdministrativeRecordDeps): RecordReading => {
  const withDb = recordDb(deps)

  /** the acts of one round, newest first, with what each comes to now */
  const list = Effect.fn('Assessment.listAdministrativeRecords')(function* (
    tenantId: string,
    batchId: string,
    filter: { page?: number; limit: number },
    as: Principal,
  ) {
    if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
      return yield* new AccessDenied({ reason: 'assessment.entry.record' })
    }
    const { items, ...pagination } = yield* withDb(
      operationsOfBatchPage({ tenantId, batchId, page: filter.page ?? 1, limit: filter.limit }),
    )
    const rows = items as unknown as Record<string, unknown>[]
    const standing = yield* withDb(
      standingOfOperations(
        tenantId,
        rows.map((row) => String(row['id'])),
      ),
    )
    return {
      ...pagination,
      items: rows.map((row) => ({
        id: String(row['id']),
        itemId: String(row['itemId']),
        itemTitle: String(row['itemTitle'] ?? ''),
        targetKind: String(row['targetKind']),
        targetSpec: row['targetSpec'] as Record<string, unknown>,
        recordedCount: Number(row['recordedCount'] ?? 0),
        voidedCount: standing.get(String(row['id']))?.voided ?? 0,
        actorName: row['actorName'] == null ? null : String(row['actorName']),
        createdAt: String(row['createdAtText']),
      })),
    }
  })

  /** one act, what it came to, and what has been done to it */
  const detail = Effect.fn('Assessment.administrativeRecordDetail')(function* (
    tenantId: string,
    operationId: string,
    as: Principal,
    rowsCursor?: string,
  ) {
    const act = yield* withDb(operationOf(tenantId, operationId))
    if (act === null) return yield* new AdministrativeRecordNotFound()
    if (!(yield* deps.holdsRecord(tenantId, act.batchId, as.userId))) {
      return yield* new AdministrativeRecordNotFound()
    }
    const rowsAfter = readQueryCursor(rowsCursor, actRowsFingerprint(operationId), ['uuid'])
    if (rowsAfter === null) return yield* cursorUnusable()
    const standing = yield* withDb(standingOfOperations(tenantId, [operationId]))
    const events = (yield* withDb(eventsOfOperation(tenantId, operationId))) as unknown as Record<
      string,
      unknown
    >[]
    // the question it settled, and the people it reached: a detail that says
    // only how many there were is a receipt, not a record
    const item = yield* withDb(itemOf(tenantId, act.itemId))
    // A page, and it says whether there is another. An act may name
    // thousands of people, and taking the first five hundred in silence made
    // the detail a receipt rather than a record - a reader had no way to
    // know the list in front of them was not the act.
    const found = (yield* withDb(
      operationRowsPage({
        tenantId,
        operationId,
        limit: ACT_ROWS_PAGE + 1,
        ...(rowsAfter === undefined ? {} : { after: rowsAfter[0]! }),
        // holding the permission in this round is what let the act be opened
        // at all; which of its people may be named is a separate question,
        // and these rows carry names and student numbers
        reach: {
          batchId: act.batchId,
          userId: as.userId,
          permissionCode: 'assessment.entry.record',
        },
      }),
    )) as unknown as Record<string, unknown>[]
    const rows = found.slice(0, ACT_ROWS_PAGE)
    const lastRow = rows[rows.length - 1]
    return {
      ...act,
      itemTitle: item?.title ?? '',
      voidedCount: standing.get(operationId)?.voided ?? 0,
      rowsNextCursor:
        found.length > ACT_ROWS_PAGE && lastRow !== undefined
          ? actRowsCursor(operationId, String(lastRow['participantId']))
          : null,
      rows: rows.map((row) => ({
        entryId: String(row['entryId']),
        participantId: String(row['participantId']),
        displayName: String(row['displayName'] ?? ''),
        businessNo: row['businessNo'] == null ? null : String(row['businessNo']),
        status: String(row['status']),
      })),
      events: events.map((row) => ({
        id: String(row['id']),
        kind: String(row['kind']),
        reason: row['reason'] == null ? null : String(row['reason']),
        affectedCount: Number(row['affectedCount'] ?? 0),
        actorName: row['actorName'] == null ? null : String(row['actorName']),
        createdAt: String(row['createdAtText']),
      })),
    }
  })

  return {
    listAdministrativeRecords: list,

    getAdministrativeRecord: detail,
  }
}
