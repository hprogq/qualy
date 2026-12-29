import { Effect } from 'effect'
import type { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { db } from '../charters/db.ts'
import type { EditionRecord } from './db.ts'
import type { FoundTable } from './tables.ts'

// The files dictionaries are made of. One is there from when it was opened,
// with the tables that were found in it, and is of a dictionary once anything
// of it is in one; until then the store may forget it.

export interface OpenedFile {
  readonly id: string
  readonly fileName: string
  readonly attachmentId: string
  readonly tables: readonly FoundTable[]
}

/** those of the files that somebody opened and nothing was made of yet, in the order they are asked for */
export const openedFiles = (as: Principal, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed<readonly OpenedFile[]>([])
    : db
        .query((k) =>
          k
            .selectFrom('DictionaryImport')
            .select(['id', 'fileName', 'attachmentId', 'tables'])
            .where('tenantId', '=', as.tenantId)
            .where('createdBy', '=', as.userId)
            .where('tables', 'is not', null)
            .where('id', 'in', [...ids])
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const byId = new Map(rows.map((row) => [row.id, row as OpenedFile]))
            return [...new Set(ids)].flatMap((id) => {
              const file = byId.get(id)
              return file === undefined ? [] : [file]
            })
          }),
        )

/**
 * Something was made of a file: the store keeps it from now on, and every
 * dictionary that came out of it says so. One the store has forgotten in the
 * meantime takes nothing away of what was made of it.
 */
export const takeFile = Effect.fnUntraced(function* (
  storage: Storage['Service'],
  as: Principal,
  { id, attachmentId, fileName }: OpenedFile,
  into: readonly Pick<EditionRecord, 'dictionaryId' | 'number'>[],
  at: Date,
) {
  const [first, ...others] = into
  if (first === undefined) return
  const { tenantId, userId } = as
  const kept = yield* storage.bind({ tenantId, attachmentId, ownerUserId: userId }).pipe(
    Effect.as(true),
    Effect.catch(() => Effect.succeed(false)),
  )
  if (!kept) return
  yield* db.query((k) =>
    k
      .updateTable('DictionaryImport')
      .set({
        tables: null,
        dictionaryId: first.dictionaryId,
        appliedTo: first.number,
        appliedAt: at,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )
  if (others.length === 0) return
  yield* db.query((k) =>
    k
      .insertInto('DictionaryImport')
      .values(
        others.map(({ dictionaryId, number }) => ({
          tenantId,
          dictionaryId,
          attachmentId,
          fileName,
          tables: null,
          createdAt: at,
          createdBy: userId,
          appliedTo: number,
          appliedAt: at,
        })),
      )
      .execute(),
  )
})
