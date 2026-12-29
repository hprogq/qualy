import { Effect } from 'effect'
import type { Storage } from '@qualy/plugin-storage/server'
import { enqueue } from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import { db } from '../charters/db.ts'
import type { SourcePage } from './sources.ts'

// Files whose pages are pictures, from when somebody has said whose the
// dictionary is to be until it is there: each waits, is read a page at a time,
// and goes once something was made of it.

export const READ_SOURCE = 'assessment.dictionary.read'

/** held until it is said for which unit; waiting, being read, or not to be read */
export type Reading = 'held' | 'waiting' | 'reading' | 'unreadable'

export interface ReadingFile {
  readonly id: string
  readonly attachmentId: string
  readonly fileName: string
  readonly orgNodeId: string
  readonly reading: Exclude<Reading, 'held'>
  readonly pages: readonly SourcePage[]
  readonly createdBy: string
}

/** one of them; null for one that is not there, or that nobody has said a unit for */
export const readingFile = (tenantId: string, id: string) =>
  db
    .query((k) =>
      k
        .selectFrom('DictionaryImport')
        .select(['id', 'attachmentId', 'fileName', 'orgNodeId', 'reading', 'pages', 'createdBy'])
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .where('orgNodeId', 'is not', null)
        .where('reading', 'is not', null)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined ? null : ({ ...row, pages: row.pages ?? [] } as unknown as ReadingFile),
      ),
    )

export const changeReading = (
  tenantId: string,
  id: string,
  change: {
    readonly reading: Reading
    readonly reason?: string | null
    readonly orgNodeId?: string
  },
) =>
  db.query((k) =>
    k
      .updateTable('DictionaryImport')
      .set(change)
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )

/** it is read from the page it was at, or from the first that nobody has read */
export const waitsAgain = (tenantId: string, id: string) =>
  Effect.andThen(
    changeReading(tenantId, id, { reading: 'waiting', reason: null }),
    enqueue([{ tenantId, kind: READ_SOURCE, subject: id }]),
  )

/**
 * Has those of some files read that are pictures, for a unit, and says how
 * many they are. The store keeps them from now on.
 */
export const readFor = Effect.fnUntraced(function* (
  storage: Storage['Service'],
  as: Principal,
  ids: readonly string[],
  orgNodeId: string,
) {
  const { tenantId, userId } = as
  const held =
    ids.length === 0
      ? []
      : yield* db.query((k) =>
          k
            .selectFrom('DictionaryImport')
            .select(['id', 'attachmentId'])
            .where('tenantId', '=', tenantId)
            .where('createdBy', '=', userId)
            .where('reading', '=', 'held')
            .where('id', 'in', [...ids])
            .execute(),
        )
  let many = 0
  for (const { id, attachmentId } of held) {
    const kept = yield* storage.bind({ tenantId, attachmentId, ownerUserId: userId }).pipe(
      Effect.as(true),
      Effect.catch(() => Effect.succeed(false)),
    )
    if (!kept) continue
    yield* changeReading(tenantId, id, { reading: 'waiting', orgNodeId })
    yield* enqueue([{ tenantId, kind: READ_SOURCE, subject: id }])
    many += 1
  }
  return many
})

/** takes one away, and the file with it where nothing else was made of that */
export const dropReading = Effect.fnUntraced(function* (
  storage: Storage['Service'],
  tenantId: string,
  id: string,
  attachmentId: string,
) {
  yield* db.query((k) =>
    k
      .deleteFrom('DictionaryImport')
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )
  const left = yield* db.query((k) =>
    k
      .selectFrom('DictionaryImport')
      .select('id')
      .where('tenantId', '=', tenantId)
      .where('attachmentId', '=', attachmentId)
      .limit(1)
      .executeTakeFirst(),
  )
  if (left === undefined) {
    yield* storage.retire({ tenantId, attachmentId }).pipe(Effect.catch(() => Effect.void))
  }
})
