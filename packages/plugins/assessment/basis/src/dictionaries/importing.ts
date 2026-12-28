import { Effect } from 'effect'
import { type Orm, transaction } from '@qualy/plugin-database/server'
import type { UploadTicket } from '@qualy/plugin-storage/upload'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { LibraryContext } from '../charters/context.ts'
import { db, jsonb } from '../charters/db.ts'
import { FILE_MOST } from '../charters/importing.ts'
import { fileOf } from '../charters/pictures.ts'
import { DictionaryImportRefused, type DictionaryNotFound, DictionaryRefused } from '../errors.ts'
import type { DictionaryAccess } from './access.ts'
import { type Column, type ColumnKind, COLUMNS_MOST, HEAD_WITHIN, ROWS_MOST } from './columns.ts'
import {
  changeEdition,
  type DictionaryRecord,
  type EditionRecord,
  editionOf,
  lastPosition,
  rowsOf,
  writeRows,
} from './db.ts'
import { draftFor, recount } from './draft.ts'
import { columnKey } from './editing.ts'
import { followable, type Mapping, matchColumns } from './matching.ts'
import { columnsAfter, type KnownRow, type Plan, planOf } from './planning.ts'
import { type FoundTable, headOf, tablesIn } from './tables.ts'

// A list somebody has as a file, brought into a dictionary.
//
// The file is opened once and its tables are kept until it is decided what
// is to become of them: which of its columns is which, and what the rows
// would do, is shown before anything is written, and worked out anew for
// every answer that is changed.

type Refusal = AccessDenied | DictionaryNotFound

/** how a file is to be read; whatever is left out is proposed */
export interface Reading {
  /** which of its tables, from 0 */
  readonly table?: number | undefined
  /** which row says what the columns are; null where none does */
  readonly head?: number | null | undefined
  readonly mappings?: readonly Mapping[] | undefined
  /** what becomes of a row that is there already */
  readonly existing?: 'update' | 'keep' | undefined
}

export interface Preview {
  readonly importId: string
  readonly fileName: string
  readonly tables: readonly { readonly name: string; readonly rows: number }[]
  readonly table: number
  readonly head: number | null
  /** what the first rows of it say, for whoever knows better which of them names the columns */
  readonly heads: readonly (readonly string[])[]
  readonly existing: 'update' | 'keep'
  readonly columns: readonly (Mapping & {
    /** what the file calls it; empty where it does not */
    readonly name: string
    readonly seen: readonly string[]
    readonly kind: ColumnKind
  })[]
  readonly counts: {
    readonly rows: number
    readonly fresh: number
    readonly changed: number
    readonly same: number
    readonly repeated: number
    /** rows without a name, which are left out */
    readonly nameless: number
  }
}

export interface ImportingMethods {
  readonly prepareUpload: (
    as: Principal,
    id: string,
    file: { readonly fileName: string; readonly declaredMime: string; readonly size: bigint },
  ) => Effect.Effect<UploadTicket, Refusal | DictionaryImportRefused>
  /** the bytes are there: what is in them, and what would become of it */
  readonly open: (
    as: Principal,
    id: string,
    reservationId: string,
  ) => Effect.Effect<Preview, Refusal | DictionaryImportRefused>
  readonly preview: (
    as: Principal,
    id: string,
    importId: string,
    reading: Reading,
  ) => Effect.Effect<Preview, Refusal | DictionaryImportRefused>
  readonly apply: (
    as: Principal,
    id: string,
    importId: string,
    reading: Reading,
  ) => Effect.Effect<
    { readonly fresh: number; readonly changed: number; readonly repeated: number },
    Refusal | DictionaryImportRefused | DictionaryRefused
  >
}

/** as many different words as show what is in a column */
const SEEN_MOST = 3
/** as many as tell one row from another, and as much of each */
const HEAD_CELLS = 6
const HEAD_LETTERS = 24

interface Kept {
  readonly id: string
  readonly fileName: string
  readonly attachmentId: string
  readonly tables: readonly FoundTable[]
}

/** a file somebody opened, for as long as they have not decided about it */
const importOf = (as: Principal, dictionaryId: string, id: string) =>
  db
    .query((k) =>
      k
        .selectFrom('DictionaryImport')
        .select(['id', 'fileName', 'attachmentId', 'tables'])
        .where('tenantId', '=', as.tenantId)
        .where('dictionaryId', '=', dictionaryId)
        .where('id', '=', id)
        .where('createdBy', '=', as.userId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.flatMap((row) =>
        row === undefined || row.tables === null
          ? Effect.fail(new DictionaryImportRefused({ reason: 'gone' }))
          : Effect.succeed(row as Kept),
      ),
    )

/** a file read as it is asked for, and the rest of it proposed */
const readAs = (
  { id, fileName, tables }: Kept,
  columns: readonly Column[],
  known: readonly KnownRow[],
  reading: Reading,
): { readonly preview: Preview; readonly plan: Plan } => {
  const chosen = reading.table !== undefined && tables[reading.table] !== undefined
  // the largest of several is the list, and the others say something about it
  const cellsOf = ({ rows }: FoundTable) => rows.length * rows[0]!.length
  const largest = tables.reduce(
    (best, one, at) => (cellsOf(one) > cellsOf(tables[best]!) ? at : best),
    0,
  )
  const table = chosen ? reading.table! : largest
  const { rows: all } = tables[table]!
  const asked = reading.head
  const head =
    asked === undefined || (asked !== null && asked >= all.length) ? headOf(all, columns) : asked
  const rows = all.slice(head === null ? 0 : head + 1)
  const wide = all[0]?.length ?? 0
  const heads = Array.from({ length: wide }, (_, at) => (head === null ? '' : all[head]![at]!))
  const cells = heads.map((_, at) => rows.map((row) => row[at]!).filter((cell) => cell !== ''))
  const proposed =
    reading.mappings ??
    matchColumns(
      columns,
      known.map((row) => row.cells),
      heads,
      rows,
    )
  const mappings = followable(
    heads.map((_, at): Mapping => proposed.find((one) => one.at === at) ?? { at, to: null }),
    columns,
    known.length === 0,
  )
  const after = columnsAfter(columns, mappings, columnKey)
  const existing = reading.existing ?? 'update'
  const plan = planOf({ ...after, known, rows, existing })
  return {
    plan,
    preview: {
      importId: id,
      fileName,
      tables: tables.map((one) => ({ name: one.name, rows: one.rows.length })),
      table,
      head,
      heads: all
        .slice(0, HEAD_WITHIN)
        .map((row) =>
          [...new Set(row.filter((cell) => cell !== ''))]
            .slice(0, HEAD_CELLS)
            .map((cell) => [...cell].slice(0, HEAD_LETTERS).join('')),
        ),
      existing,
      columns: mappings.map((mapping, at) => {
        const key = after.keys.get(at)
        const column = after.columns.find((one) => one.key === key)
        return {
          ...mapping,
          name: heads[at]!,
          seen: [...new Set(cells[at]!)].slice(0, SEEN_MOST),
          kind: column?.kind ?? mapping.as?.kind ?? 'text',
        }
      }),
      counts: {
        rows: plan.rows,
        fresh: plan.fresh.length,
        changed: plan.changed.length,
        same: plan.same,
        repeated: plan.repeated,
        nameless: plan.nameless,
      },
    },
  }
}

export const makeImporting = (
  { withDb, by, access, storage, documents }: LibraryContext,
  { hold, seen }: DictionaryAccess,
): ImportingMethods => {
  /** the dictionary as its keepers have it: what is being changed, or else what is in force */
  const asKept = Effect.fnUntraced(function* (tenantId: string, dictionary: DictionaryRecord) {
    const id = dictionary.draftEditionId ?? dictionary.currentEditionId
    const edition = id === null ? null : yield* editionOf(tenantId, id)
    return {
      columns: edition?.columns ?? [],
      known: edition === null ? [] : yield* rowsOf(tenantId, edition),
    }
  })

  /** one somebody keeps, for as long as it takes to look at it */
  const kept = Effect.fnUntraced(function* (as: Principal, id: string) {
    const { dictionary } = yield* seen(as, id)
    yield* access.requireAt(as, dictionary.orgNodeId)
    return dictionary
  })

  return {
    prepareUpload: Effect.fn('Dictionaries.prepareUpload')(function* (as, id, file) {
      yield* withDb(kept(as, id))
      return yield* storage
        .prepareUpload({
          tenantId: as.tenantId,
          ownerUserId: as.userId,
          filename: file.fileName,
          declaredMime: file.declaredMime,
          size: file.size,
          maxFileBytes: FILE_MOST,
        })
        .pipe(
          Effect.catchTags({
            STORAGE_UPLOAD_REFUSED: ({ reason }) => new DictionaryImportRefused({ reason }),
            STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
          }),
        )
    }),

    open: Effect.fn('Dictionaries.openFile')(function* (as, id, reservationId) {
      yield* withDb(kept(as, id))
      const file = yield* storage
        .completeUpload({ tenantId: as.tenantId, ownerUserId: as.userId, reservationId })
        .pipe(
          Effect.catchTags({
            STORAGE_RESERVATION_NOT_FOUND: () => new DictionaryImportRefused({ reason: 'gone' }),
            STORAGE_RESERVATION_INVALID: ({ reason }) => new DictionaryImportRefused({ reason }),
            STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
          }),
        )
      const bytes = yield* fileOf(storage, as.tenantId, file.id)
      if (bytes === null) return yield* new DictionaryImportRefused({ reason: 'gone' })
      const opened = yield* documents
        .open(bytes)
        .pipe(Effect.mapError(() => new DictionaryImportRefused({ reason: 'busy' })))
      const tables = tablesIn(opened)
      if (typeof tables === 'string') return yield* new DictionaryImportRefused({ reason: tables })
      const { dictionary, row } = yield* withDb(
        transaction(
          Effect.gen(function* () {
            const held = yield* hold(as, id)
            const { at, userId } = yield* by(as)
            const added = yield* db.query((k) =>
              k
                .insertInto('DictionaryImport')
                .values({
                  tenantId: as.tenantId,
                  dictionaryId: id,
                  attachmentId: file.id,
                  fileName: file.filename.slice(0, 255),
                  tables: jsonb([...tables]),
                  createdAt: at,
                  createdBy: userId,
                })
                .returning(['id', 'fileName', 'attachmentId'])
                .executeTakeFirstOrThrow(),
            )
            return { dictionary: held, row: added }
          }),
        ),
      )
      const { columns, known } = yield* withDb(asKept(as.tenantId, dictionary))
      return readAs({ ...row, tables }, columns, known, {}).preview
    }),

    preview: Effect.fn('Dictionaries.preview')((as, id, importId, reading) =>
      withDb(
        Effect.gen(function* () {
          const dictionary = yield* kept(as, id)
          const file = yield* importOf(as, id, importId)
          const { columns, known } = yield* asKept(as.tenantId, dictionary)
          return readAs(file, columns, known, reading).preview
        }),
      ),
    ),

    apply: Effect.fn('Dictionaries.apply')((as, id, importId, reading) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const dictionary = yield* hold(as, id)
            const file = yield* importOf(as, id, importId)
            const who = yield* by(as)
            const draft = yield* draftFor(tenantId, dictionary, who)
            const known = yield* rowsOf(tenantId, draft)
            const { plan } = readAs(file, draft.columns, known, reading)
            if (
              known.length + plan.fresh.length > ROWS_MOST ||
              plan.columns.length > COLUMNS_MOST
            ) {
              return yield* new DictionaryRefused({ reason: 'too-many' })
            }
            // whatever was taken for the names of it, no row has any
            if (plan.nameless > 0 && plan.fresh.length + plan.changed.length + plan.same === 0) {
              return yield* new DictionaryRefused({ reason: 'empty' })
            }
            const last = yield* lastPosition(tenantId, draft)
            yield* writeRows(
              tenantId,
              draft,
              [
                ...plan.changed.map(({ key, position, revision, to }) => ({
                  key,
                  position,
                  revision: revision + 1,
                  cells: to,
                })),
                ...plan.fresh.map((cells, n) => ({
                  key: null,
                  position: last + n + 1,
                  revision: 1,
                  cells,
                })),
              ],
              who,
            )
            const altered = yield* withColumns(tenantId, draft, plan.columns, who)
            // from now on something was made of the file, and the store keeps it
            yield* storage
              .bind({ tenantId, attachmentId: file.attachmentId, ownerUserId: as.userId })
              .pipe(Effect.mapError(() => new DictionaryImportRefused({ reason: 'gone' })))
            yield* db.query((k) =>
              k
                .updateTable('DictionaryImport')
                .set({ tables: null, appliedAt: who.at, appliedTo: draft.number })
                .where('tenantId', '=', tenantId)
                .where('id', '=', importId)
                .execute(),
            )
            const { repeated } = yield* recount(tenantId, dictionary, altered, who)
            return { fresh: plan.fresh.length, changed: plan.changed.length, repeated }
          }),
        ),
      ),
    ),
  }
}

/** the edition with the columns a file brought, where it brought any */
const withColumns = (
  tenantId: string,
  draft: EditionRecord,
  columns: readonly Column[],
  who: Parameters<typeof changeEdition>[3],
): Effect.Effect<EditionRecord, Effect.Error<ReturnType<typeof changeEdition>>, Orm> => {
  const alike =
    columns.length === draft.columns.length &&
    columns.every(({ key }, at) => draft.columns[at]!.key === key)
  return alike
    ? Effect.succeed(draft)
    : Effect.as(changeEdition(tenantId, draft.id, { columns }, who), {
        ...draft,
        columns,
        revision: draft.revision + 1,
      })
}
