import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { unitsAsRead } from '@qualy/org-contract'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  openWorkbook,
  readTable,
  readWorkbook,
  sheetsOf,
  SPREADSHEET_LIMITS,
} from '@qualy/spreadsheet'
import type { ImportBasics } from './basics.ts'
import type { ImportDeps } from './deps.ts'
import { UserImportBusy, UserImportInvalid, UserImportSourceUnavailable } from './errors.ts'
import { type ImportRequest, MANAGE } from './model.ts'
import type { Planning } from './planning.ts'
import { assignableUserTypes, unitsReached } from './rows.ts'
import type { ImportSource } from './source.ts'

// Everything before an import is made: the file, its table, and a look at the plan.

/** as many of its rows as a file is shown by */
const SAMPLE_ROWS = 30

export const makePreparing = (
  deps: ImportDeps,
  { dieQuery, requireManageSomewhere }: ImportBasics,
  { stagedFile, bytesOf, unreadable }: ImportSource,
  { plan, previewOf }: Planning,
) => {
  const { withDb, storage, org, rbac } = deps

  const options = Effect.fn('DirectoryImport.options')(function* (
    tenantId: string,
    as: Principal,
    locale: SupportedLocale,
  ) {
    // the screen is behind manage somewhere; the grammar is not a secret
    // from somebody who may create people
    yield* requireManageSomewhere(as)
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    const [types, rules, root, userTypes, units] = yield* Effect.all([
      org.types(tenantId),
      org.rules(tenantId),
      org.rootNode(tenantId),
      dieQuery(withDb(assignableUserTypes(tenantId))),
      dieQuery(withDb(unitsReached(tenantId, scope))),
    ])
    return {
      userTypes,
      orgTypes: types,
      rules,
      root: root === null ? null : { id: root.id, name: root.name, orgTypeId: root.orgTypeId },
      units: unitsAsRead(units, locale).map(({ id, name, parentId, orgTypeId }) => ({
        id,
        name,
        parentId,
        orgTypeId,
      })),
    }
  })

  const prepareUpload = Effect.fn('DirectoryImport.prepareUpload')(function* (
    tenantId: string,
    input: { readonly filename: string; readonly declaredMime: string; readonly size: string },
    as: Principal,
  ) {
    yield* requireManageSomewhere(as)
    return yield* storage
      .prepareUpload({
        tenantId,
        ownerUserId: as.userId,
        filename: input.filename,
        declaredMime: input.declaredMime,
        size: BigInt(input.size),
        // no bigger than the reader will open: a larger file would be
        // stored, counted against the uploader's quota, and never read
        maxFileBytes: BigInt(SPREADSHEET_LIMITS.maxFileBytes),
      })
      .pipe(
        Effect.catchTags({
          STORAGE_UPLOAD_REFUSED: (refused) =>
            refused.reason === 'file-too-large'
              ? new UserImportInvalid({
                  issues: [
                    { rowNo: null, field: null, severity: 'error', reason: 'file-too-large' },
                  ],
                })
              : new AccessDenied({ reason: refused.reason }),
          STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
        }),
      )
  })

  const completeUpload = Effect.fn('DirectoryImport.completeUpload')(function* (
    tenantId: string,
    reservationId: string,
    as: Principal,
  ) {
    return yield* storage.completeUpload({ tenantId, ownerUserId: as.userId, reservationId }).pipe(
      Effect.map((meta) => ({ id: meta.id, filename: meta.filename, size: meta.size.toString() })),
      Effect.catchTags({
        STORAGE_RESERVATION_NOT_FOUND: () => new UserImportSourceUnavailable(),
        STORAGE_RESERVATION_INVALID: () => new UserImportSourceUnavailable(),
        STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
      }),
    )
  })

  const inspect = Effect.fn('DirectoryImport.inspect')(function* (
    tenantId: string,
    attachmentId: string,
    choice: { readonly sheet?: string; readonly headerRow?: number },
    as: Principal,
  ) {
    yield* requireManageSomewhere(as)
    yield* stagedFile(tenantId, attachmentId, as)
    return yield* readWorkbook({
      bytes: bytesOf(tenantId, attachmentId, as),
      read: async (bytes) => {
        const book = await openWorkbook(bytes)
        const sheets = sheetsOf(book)
        const sheet = choice.sheet ?? sheets[0]?.name ?? ''
        const table = readTable(book, sheet, { headerRow: choice.headerRow ?? 1 })
        return {
          sheets,
          table: {
            sheet: table.sheet,
            headerRow: table.headerRow,
            headers: table.headers,
            rowCount: table.rows.length,
            sample: table.rows.slice(0, SAMPLE_ROWS),
          },
        }
      },
      refused: unreadable,
      busy: () => new UserImportBusy(),
    })
  })

  const preview = Effect.fn('DirectoryImport.preview')(function* (
    tenantId: string,
    input: ImportRequest,
    as: Principal,
  ) {
    return previewOf(yield* plan(tenantId, input, as))
  })

  return {
    options,

    prepareUpload,

    completeUpload,

    inspect,

    preview,
  }
}
