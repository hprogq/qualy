import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { AccessReading } from '../access/reading.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound } from '../errors.ts'
import { revisionsByIdOf } from '../item/db.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { currentRecognitionsOfEntries } from '../scoring/recognition-db.ts'
import { recognitionFormFields } from '../scoring/recognition.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { type AdministrativeEntryRow, listAdministrativeEntriesPage } from './administrative-db.ts'

// The assessment service: the engine's answers, wired to rows. Every write
// serializes on its batch row, "entered" is decided by the clock, and the
// engine's structured refusals go to the wire as they are.

/**
 * One row of the administrative record book, assembled.
 *
 * The cursor rides with the row rather than being recomputed by the handler:
 * the keyset is the row's own creation instant, and the handler has no
 * business knowing which two columns that is.
 */
interface AdministrativeEntryView {
  readonly entryId: string
  readonly participant: {
    readonly id: string
    readonly userId: string
    readonly displayName: string
    readonly businessNo: string | null
  }
  readonly item: { readonly id: string; readonly title: string }
  readonly source: 'record' | 'import'
  readonly status: AdministrativeEntryRow['status']
  readonly revision: {
    readonly id: string
    readonly payload: Record<string, unknown>
    readonly note: string | null
    readonly actorId: string
    readonly actorName: string | null
    readonly createdAt: string
  }
  readonly recognition: {
    readonly id: string
    readonly itemRevisionId: string
    readonly values: Record<string, unknown>
    readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
    /** whose determination it is, off its own row rather than the filing's */
    readonly source: 'review' | 'record' | 'import' | 'system' | 'redetermination'
    readonly actorName: string | null
    readonly createdAt: string
  } | null
  readonly importId: string | null
  /** the bulk act it was settled by, when it was settled by one */
  readonly operationId: string | null
}

export interface AdministrativeListing {
  /**
   * The book of administrative facts in one round, newest first.
   *
   * Read by the same two doors the roster is: whoever administers the
   * round sees all of it, and whoever is here on recording authority sees
   * the part they may record on - intersected in sql, because a page
   * filtered afterwards has already read and counted other people's.
   */
  readonly listAdministrativeEntries: (
    tenantId: string,
    batchId: string,
    filter: {
      q?: string
      entryId?: string
      itemId?: string
      source?: 'record' | 'import'
      status?: AdministrativeEntryRow['status']
      orgNodeIds?: readonly string[]
      orgScope?: 'self' | 'subtree'
      page?: number
      limit: number
    },
    as: Principal,
  ) => Effect.Effect<
    { items: readonly AdministrativeEntryView[]; total: number; page: number; pageSize: number },
    BatchNotFound | AccessDenied
  >
}

export const makeAdministrativeListing = (
  { withDb }: ServiceContext,
  { batchAuthority }: AccessReading,
  { requireRosterReach }: BatchAuthority,
): AdministrativeListing => {
  return {
    listAdministrativeEntries: Effect.fn('Assessment.listAdministrativeEntries')(
      function* (tenantId, batchId, filter, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // the same two doors the roster has: administering the round reads
        // all of it, recording on it reads what may be recorded on
        const administers = yield* Effect.match(requireRosterReach(as, tenantId, batchId), {
          onSuccess: () => true,
          onFailure: () => false,
        })
        if (!administers) {
          const records = (yield* batchAuthority(tenantId, batchId, as.userId)).has(
            'assessment.entry.record',
          )
          if (!records) yield* requireRosterReach(as, tenantId, batchId)
        }
        const { items: rows, ...pagination } = yield* dieQuery(
          withDb(
            listAdministrativeEntriesPage({
              tenantId,
              batchId,
              ...filter,
              ...(administers
                ? {}
                : { reach: { userId: as.userId, permissionCode: 'assessment.entry.record' } }),
            }),
          ),
        )
        if (rows.length === 0) return { ...pagination, items: [] }
        // What each fact currently stands determined as, read through the
        // question version it was JUDGED under - never the question as it
        // stands today. A determination read through a schema it was not
        // made against is a determination misread, and three months is long
        // enough for a paper to have moved.
        const determinations = yield* dieQuery(
          withDb(
            currentRecognitionsOfEntries(
              tenantId,
              rows.map((row) => row.entryId),
            ),
          ),
        )
        const byEntry = new Map(determinations.map((one) => [one.entryId, one]))
        const revisionIds = [...new Set(rows.map((row) => row.itemRevisionId))]
        const revisions = yield* dieQuery(withDb(revisionsByIdOf(tenantId, revisionIds)))
        const fieldsOfRevision = new Map<
          string,
          readonly { readonly id: string; readonly schema: unknown }[]
        >()
        for (const [id, revision] of revisions) {
          // a revision whose plan will not read is an operational defect, not
          // a reason this page cannot be drawn: it shows the values without
          // the words for them rather than refusing the whole book
          const plan = yield* Effect.option(readScoringPlan(revision))
          const fields = plan._tag === 'Some' ? recognitionFormFields(plan.value) : null
          fieldsOfRevision.set(id, fields ?? [])
        }
        return {
          ...pagination,
          items: rows.map((row): AdministrativeEntryView => {
            const determined = byEntry.get(row.entryId)
            return {
              entryId: row.entryId,
              participant: {
                id: row.participantId,
                userId: row.participantUserId,
                displayName: row.participantName,
                businessNo: row.participantBusinessNo,
              },
              item: { id: row.itemId, title: row.itemTitle },
              source: row.source,
              status: row.status,
              revision: {
                id: row.revisionId,
                payload: row.payload,
                note: row.note,
                actorId: row.actorId,
                actorName: row.actorName,
                createdAt: new Date(row.recordedAt).toISOString(),
              },
              recognition:
                determined === undefined
                  ? null
                  : {
                      id: determined.id,
                      itemRevisionId: row.itemRevisionId,
                      values: determined.values,
                      fields: fieldsOfRevision.get(row.itemRevisionId) ?? [],
                      source: determined.source,
                      actorName: determined.createdByName,
                      createdAt: new Date(determined.createdAt).toISOString(),
                    },
              importId: row.importId,
              operationId: row.operationId,
            }
          }),
        }
      },
    ),
  }
}
