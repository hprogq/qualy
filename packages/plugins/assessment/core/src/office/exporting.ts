import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { makeWorkbook } from '@qualy/spreadsheet'
import { OfficeRecordsExported } from '../actions.ts'
import type { BatchNotFound, ExportTooLarge } from '../errors.ts'
import { filesAtOnce } from '../files/sheets.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import type { ListRequest } from '../round-claims/asking.ts'
import type { RecordingAct } from '../round-claims/claims-db.ts'
import { exportWords } from '../round-claims/export-words.ts'
import { makeListsOf, writeLists } from '../round-claims/exporting.ts'
import { dieQuery } from '../server/context.ts'
import type { OfficeAsking, OfficeDeps } from './asking.ts'
import { makeRecordLines } from './lines.ts'

// What the office recorded as a workbook: the ones chosen, or whatever a list
// is narrowed to, in its order. That a copy of it left the system is in the
// trail (§18); what was in it is not.

export interface OfficeExportRequest extends Omit<ListRequest, 'basis' | 'people'> {
  /** only these, whatever the list says */
  readonly ids?: readonly string[] | undefined
  readonly act?: RecordingAct | undefined
  /** a sheet for each unit instead of one for all of them */
  readonly sheets: 'one' | 'each'
}

export interface OfficeExporting {
  readonly exportOfficeRecords: (
    tenantId: string,
    batchId: string,
    request: OfficeExportRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<
    Uint8Array,
    BatchNotFound | AccessDenied | BadRequest | ExportTooLarge,
    ScoringRuntimeCatalog
  >
}

export const makeOfficeExporting = (
  deps: OfficeDeps,
  { readerOf }: OfficeAsking,
): OfficeExporting => {
  const { withDb, audit } = deps
  const listsOf = makeListsOf(deps)
  const linesOf = makeRecordLines(deps)
  return {
    exportOfficeRecords: Effect.fn('Assessment.exportOfficeRecords')(
      function* (tenantId, batchId, request, locale, as) {
        const { batch, scope } = yield* readerOf(tenantId, batchId, as)
        const words = exportWords({
          locale,
          timezone: batch.timezone,
          businessNo: yield* deps.businessNoLabel(tenantId, locale),
        })
        return yield* filesAtOnce.withPermits(1)(
          Effect.gen(function* () {
            const lists = yield* listsOf(
              { ...scope, office: true, act: request.act },
              request,
              locale,
            )
            const book = makeWorkbook()
            const written = yield* dieQuery(
              withDb(
                transaction(
                  writeLists(book, words, {
                    tenantId,
                    lists,
                    shown:
                      request.columns === undefined ? null : new Set(request.columns.split(',')),
                    sheets: request.sheets,
                    name: words.say.records,
                    result: words.records,
                    read: (rows) => linesOf(tenantId, batch, rows, { search: '', as: null }),
                  }),
                  { isolation: 'repeatable read', readOnly: true },
                ),
              ),
            )
            const bytes = yield* Effect.promise(() => book.finish())
            yield* audit.record(OfficeRecordsExported, {
              tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: batchId, label: batch.name },
              details: { rows: written.length },
            })
            return bytes
          }),
        )
      },
    ),
  }
}
