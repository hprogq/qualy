import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { openWorkbook, readTable, readWorkbook, SpreadsheetUnreadable } from '@qualy/spreadsheet'
import type { ImportDeps } from './deps.ts'
import {
  UserImportBusy,
  UserImportInvalid,
  UserImportSourceUnavailable,
  UserImportSourceUsed,
} from './errors.ts'
import { readSourceBytes } from './read-source.ts'

// The file an import is read from.

export const importSource = (deps: ImportDeps) => {
  const { storage } = deps

  const stagedFile = Effect.fn('DirectoryImport.stagedFile')(function* (
    tenantId: string,
    attachmentId: string,
    as: Principal,
  ) {
    const meta = yield* storage
      .metadata({ tenantId, attachmentId })
      .pipe(Effect.catch(() => Effect.fail(new UserImportSourceUnavailable())))
    // the file is the uploader's until it is bound: nobody else reads it,
    // and nothing else is committed from it. Bound is what a committed
    // import leaves behind, which is the one answer worth its own word.
    if (meta.ownerUserId !== as.userId) return yield* new UserImportSourceUnavailable()
    if (meta.status === 'bound') return yield* new UserImportSourceUsed()
    if (meta.status !== 'staged') return yield* new UserImportSourceUnavailable()
    return meta
  })

  const bytesOf = Effect.fn('DirectoryImport.bytesOf')(function* (
    tenantId: string,
    attachmentId: string,
    as: Principal,
  ) {
    const opened = yield* storage
      .read({ tenantId, attachmentId }, (meta) =>
        meta.ownerUserId === as.userId
          ? Effect.void
          : Effect.fail(new UserImportSourceUnavailable()),
      )
      .pipe(
        Effect.catchTags({
          STORAGE_ATTACHMENT_NOT_FOUND: () => new UserImportSourceUnavailable(),
          STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
        }),
      )
    return yield* readSourceBytes(opened).pipe(
      Effect.catch((error) =>
        Effect.fail(
          new UserImportInvalid({
            issues: [{ rowNo: null, field: null, severity: 'error', reason: error.reason }],
          }),
        ),
      ),
    )
  }, Effect.scoped)

  /** a refusal from the engine, said as the one issue it is */
  const unreadable = (error: unknown) =>
    error instanceof SpreadsheetUnreadable
      ? new UserImportInvalid({
          issues: [
            {
              rowNo: error.rowNo,
              field: error.column,
              severity: 'error',
              reason: error.reason,
            },
          ],
        })
      : new UserImportInvalid({
          issues: [{ rowNo: null, field: null, severity: 'error', reason: 'unreadable' }],
        })

  /** one sheet of the staged file as a table, read under the process's one workbook permit */
  const tableOf = Effect.fn('DirectoryImport.tableOf')(function* (
    tenantId: string,
    attachmentId: string,
    as: Principal,
    sheet: string,
    headerRow: number,
  ) {
    return yield* readWorkbook({
      bytes: bytesOf(tenantId, attachmentId, as),
      read: async (bytes) => readTable(await openWorkbook(bytes), sheet, { headerRow }),
      refused: unreadable,
      busy: () => new UserImportBusy(),
    })
  })

  return {
    stagedFile,
    bytesOf,
    unreadable,
    tableOf,
  }
}

export type ImportSource = ReturnType<typeof importSource>
