import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { AdministrativeImportNotFound } from '../errors.ts'
import { dieQuery } from '../server/context.ts'
import { importDetailOf, importReachable } from './db.ts'
import type { AdministrativeImportDeps } from './deps.ts'

// Whose import somebody may open.

export const makeImportReach = (deps: AdministrativeImportDeps) => {
  const { withDb } = deps

  /**
   * An import this reader may look back on, or nothing.
   *
   * An import is the round's record, not the uploader's: the office decided
   * these facts, and whoever pressed the button is provenance. So the door is
   * the recording authority in the round, held now - by whoever holds it now,
   * whatever became of the person who made the import or of the people in
   * it. Somebody without it is told the import does not exist, because
   * telling "not yours" from "no such import" would say where files are.
   */
  const visibleImport = (tenantId: string, importId: string, as: Principal) =>
    Effect.gen(function* () {
      const found = yield* dieQuery(withDb(importDetailOf(tenantId, importId)))
      if (found === null) return yield* new AdministrativeImportNotFound()
      if (!(yield* deps.holdsRecord(tenantId, found.batchId, as.userId))) {
        return yield* new AdministrativeImportNotFound()
      }
      return found
    })

  /**
   * An import whose people this reader all reaches, or a refusal.
   *
   * The rows and the original workbook are a list of names. A reader whose
   * reach covers part of the round may know the import happened - it is the
   * round's history - but may not read the rest of the list through it.
   */
  const reachableImport = (tenantId: string, importId: string, as: Principal) =>
    Effect.gen(function* () {
      const found = yield* visibleImport(tenantId, importId, as)
      const reaches = yield* dieQuery(
        withDb(importReachable({ tenantId, batchId: found.batchId, importId, userId: as.userId })),
      )
      if (!reaches) {
        return yield* new AccessDenied({
          reason: 'the import names people outside your recording reach',
        })
      }
      return found
    })

  return {
    visibleImport,
    reachableImport,
  }
}

export type ImportReach = ReturnType<typeof makeImportReach>
