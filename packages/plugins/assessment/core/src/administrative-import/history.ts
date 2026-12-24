import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { AdministrativeImportNotFound, BatchNotFound } from '../errors.ts'
import { revisionsByIdOf } from '../item/db.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { currentRecognitionsOfEntries } from '../scoring/recognition-db.ts'
import { recognitionFormFields } from '../scoring/recognition.ts'
import { dieQuery } from '../server/context.ts'
import {
  eventsOfImport,
  importReachable,
  importRowsPage,
  importsOfBatchPage,
  type ImportStanding,
  reversalCandidatesOf,
  standingOfImports,
} from './db.ts'
import type { AdministrativeImportDeps } from './deps.ts'
import type { ImportReach } from './reach.ts'
import type {
  AdministrativeImportDetail,
  AdministrativeImportRowView,
  AdministrativeImportView,
  Standing,
} from './views.ts'

// The imports of a round, and the rows of one.

const standingOf = (counted: ImportStanding | undefined): Standing => ({
  approved: counted?.approved ?? 0,
  inReview: counted?.inReview ?? 0,
  rejected: counted?.rejected ?? 0,
  voided: counted?.voided ?? 0,
  other: counted?.other ?? 0,
})

const personOf = (id: string | null, name: string | null) =>
  id === null ? null : { id, name: name ?? '' }

export interface HistoryMethods {
  /**
   * The imports of a round, newest first, to anybody who may record in it.
   *
   * An import is the round's record: the office decided these facts, and the
   * person who uploaded the file is its provenance, not its owner. A later
   * administrator sees what was imported before their time, and the person
   * who imported it losing their post or their account changes nothing here.
   */
  readonly listAdministrativeImports: (
    tenantId: string,
    batchId: string,
    page: { page?: number; limit: number },
    as: Principal,
  ) => Effect.Effect<
    { items: readonly AdministrativeImportView[]; total: number; page: number; pageSize: number },
    BatchNotFound | AccessDenied
  >
  /**
   * One import, by the same rule the history is read by. An import in a
   * round this reader may not record in does not exist for them: telling
   * "not yours" from "no such import" would say where files are.
   */
  readonly getAdministrativeImport: (
    tenantId: string,
    importId: string,
    as: Principal,
  ) => Effect.Effect<AdministrativeImportDetail, AdministrativeImportNotFound>
  /** the rows of one import in the file's own order, each with the fact it became */
  readonly listAdministrativeImportRows: (
    tenantId: string,
    importId: string,
    page: { page?: number; limit: number },
    as: Principal,
  ) => Effect.Effect<
    {
      items: readonly AdministrativeImportRowView[]
      total: number
      page: number
      pageSize: number
    },
    AdministrativeImportNotFound | AccessDenied
  >
}

export const makeHistoryMethods = (
  deps: AdministrativeImportDeps,
  { visibleImport, reachableImport }: ImportReach,
): HistoryMethods => {
  const { withDb } = deps

  const listAdministrativeImports: HistoryMethods['listAdministrativeImports'] = Effect.fn(
    'Assessment.listAdministrativeImports',
  )(function* (tenantId, batchId, page, as) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (!batch) return yield* new BatchNotFound()
    // the round's history, so the recording authority is the door and the
    // whole of it: every import of the round, whoever made it
    if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
      return yield* new AccessDenied({ reason: 'cannot record on this batch' })
    }
    const { items: rows, ...pagination } = yield* dieQuery(
      withDb(
        importsOfBatchPage({
          tenantId,
          batchId,
          page: page.page ?? 1,
          limit: page.limit,
        }),
      ),
    )
    if (rows.length === 0) return { ...pagination, items: [] }
    const standing = yield* dieQuery(
      withDb(
        standingOfImports(
          tenantId,
          rows.map((row) => row.id),
        ),
      ),
    )
    // The original file's identity is part of the list of names, not part
    // of the fact that an import happened: a workbook called
    // 软件2301张三李四处分名单.xlsx says who is in it. So it is asked for
    // per row, behind the same reach the rows themselves are.
    const reaches = new Map<string, boolean>()
    for (const row of rows) {
      reaches.set(
        row.id,
        yield* dieQuery(
          withDb(
            importReachable({
              tenantId,
              batchId: row.batchId,
              importId: row.id,
              userId: as.userId,
            }),
          ),
        ),
      )
    }
    return {
      ...pagination,
      items: rows.map((row): AdministrativeImportView => ({
        id: row.id,
        item: { id: row.itemId, title: row.itemTitle },
        source:
          reaches.get(row.id) === true
            ? { available: true, filename: row.filename, size: row.sizeBytes, integrity: null }
            : { available: false },
        actor: personOf(row.actorId, row.actorName),
        createdAt: new Date(row.createdAt).toISOString(),
        importedCount: row.importedCount,
        standing: standingOf(standing.get(row.id)),
      })),
    }
  })

  const getAdministrativeImport: HistoryMethods['getAdministrativeImport'] = Effect.fn(
    'Assessment.getAdministrativeImport',
  )(function* (tenantId, importId, as) {
    const found = yield* visibleImport(tenantId, importId, as)
    // the detail opens for anyone who may know the import happened; the
    // original file's identity is the list of names, and waits for reach
    const reachesAll = yield* dieQuery(
      withDb(importReachable({ tenantId, batchId: found.batchId, importId, userId: as.userId })),
    )
    const [standing, events, candidates] = yield* Effect.all([
      dieQuery(withDb(standingOfImports(tenantId, [importId]))),
      dieQuery(withDb(eventsOfImport(tenantId, importId))),
      dieQuery(
        withDb(
          reversalCandidatesOf(tenantId, importId, { batchId: found.batchId, userId: as.userId }),
        ),
      ),
    ])
    // Offered only when pressing it could work: something still in effect,
    // a round that is not archived, every person it would touch within
    // this reader's reach and admitted by the phase. The reversal asks all
    // of it again; this only keeps a button off the screen that would
    // certainly be refused.
    const live = candidates.filter((one) => one.status !== 'voided')
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, found.batchId)))
    const gate = yield* deps
      .recordGate(as, found.batchId, found.itemId)
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
    const reverse =
      live.length > 0 &&
      batch !== null &&
      batch.status !== 'archived' &&
      live.every(
        (one) =>
          one.reached && one.participantUserId !== as.userId && gate(one.participantId).allowed,
      )
    return {
      id: found.id,
      batchId: found.batchId,
      item: { id: found.itemId, title: found.itemTitle },
      itemRevision: { id: found.itemRevisionId, revisionNo: found.itemRevisionNo },
      source: reachesAll
        ? {
            available: true as const,
            attachmentId: found.sourceAttachmentId,
            filename: found.filenameSnapshot,
            size: found.sizeBytes,
            integrity:
              found.contentHashAlgorithm === null || found.contentHash === null
                ? null
                : { algorithm: found.contentHashAlgorithm, value: found.contentHash },
          }
        : { available: false as const },
      actor: personOf(found.actorId, found.actorName),
      createdAt: new Date(found.createdAt).toISOString(),
      // The basis and the reasons are free text, and what an office writes
      // there is as often as not the names: 关于给予王五等 3 人通报批评的决定.
      // They wait for the same reach the file's name does.
      defaultBasis: reachesAll ? found.defaultBasis : null,
      importedCount: found.importedCount,
      standing: standingOf(standing.get(importId)),
      reversals: events
        .filter((event) => event.kind === 'reversed')
        .map((event) => ({
          id: event.id,
          actor: personOf(event.actorId, event.actorName),
          reason: reachesAll ? event.reason : null,
          affectedCount: event.affectedCount,
          createdAt: new Date(event.createdAt).toISOString(),
        })),
      capabilities: { reverse },
    }
  })

  const listAdministrativeImportRows: HistoryMethods['listAdministrativeImportRows'] = Effect.fn(
    'Assessment.listAdministrativeImportRows',
  )(function* (tenantId, importId, page, as) {
    yield* reachableImport(tenantId, importId, as)
    const { items: rows, ...pagination } = yield* dieQuery(
      withDb(
        importRowsPage({
          tenantId,
          importId,
          page: page.page ?? 1,
          limit: page.limit,
        }),
      ),
    )
    if (rows.length === 0) return { ...pagination, items: [] }
    // what each fact currently stands determined as, read through the
    // question version it was judged under - the same reading the record
    // book gives, so a row here and its line there never disagree
    const determinations = yield* dieQuery(
      withDb(
        currentRecognitionsOfEntries(
          tenantId,
          rows.map((row) => row.entryId),
        ),
      ),
    )
    const byEntry = new Map(determinations.map((one) => [one.entryId, one]))
    const revisions = yield* dieQuery(
      withDb(revisionsByIdOf(tenantId, [...new Set(rows.map((row) => row.itemRevisionId))])),
    )
    const fieldsOfRevision = new Map<
      string,
      readonly { readonly id: string; readonly schema: unknown }[]
    >()
    for (const [id, revision] of revisions) {
      const plan = yield* Effect.option(readScoringPlan(revision))
      fieldsOfRevision.set(
        id,
        plan._tag === 'Some' ? (recognitionFormFields(plan.value) ?? []) : [],
      )
    }
    return {
      ...pagination,
      items: rows.map((row): AdministrativeImportRowView => {
        const determined = byEntry.get(row.entryId)
        return {
          rowNo: row.rowNo,
          entryId: row.entryId,
          participant: {
            id: row.participantId,
            displayName: row.displayName,
            businessNo: row.businessNo,
          },
          businessNoSnapshot: row.businessNoSnapshot,
          displayNameSnapshot: row.displayNameSnapshot,
          status: row.status,
          recognition:
            determined === undefined
              ? null
              : {
                  id: determined.id,
                  itemRevisionId: row.itemRevisionId,
                  values: determined.values,
                  fields: fieldsOfRevision.get(row.itemRevisionId) ?? [],
                },
        }
      }),
    }
  })

  return {
    listAdministrativeImports,

    getAdministrativeImport,

    listAdministrativeImportRows,
  }
}
