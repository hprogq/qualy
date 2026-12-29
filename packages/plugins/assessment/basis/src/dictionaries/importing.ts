import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { UploadTicket } from '@qualy/plugin-storage/upload'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { LibraryContext } from '../charters/context.ts'
import { db, jsonb } from '../charters/db.ts'
import { FILE_MOST } from '../charters/importing.ts'
import { fileOf } from '../charters/pictures.ts'
import { DictionaryImportRefused, DictionaryNotFound, DictionaryRefused } from '../errors.ts'
import { type Cells, type Column, COLUMNS_MOST, ROWS_MOST } from './columns.ts'
import { type By, type EditionRecord, writeRows } from './db.ts'
import { recount } from './draft.ts'
import { begin, columnKey } from './editing.ts'
import { type OpenedFile, openedFiles, takeFile } from './files.ts'
import { dropReading, readFor, readingFile, waitsAgain } from './reading-files.ts'
import { pagesIn } from './sources.ts'
import { listOf, type MadeList, nameOfFile, oneList, type ReadTable, readTable } from './lists.ts'
import { type FoundTable, tablesIn } from './tables.ts'
import { partSize } from './viewing.ts'
import { openedWhole } from './whole.ts'

// A list somebody has as a file.
//
// The file is opened once and its tables are kept until it is decided what
// is to become of them: dictionaries of their own, or rows of one that is
// there. Nothing is asked about its columns on the way in; whatever was read
// wrongly is put right in the dictionary, which nobody goes by before it is
// published.

/** a table of a file, as somebody chooses among several */
export interface TableLine {
  /** what stands over it; empty where nothing does */
  readonly name: string
  /** the first and the last page it stands on, where the file has pages */
  readonly pages: readonly [from: number, to: number] | null
  readonly rows: number
  readonly columns: readonly string[]
  /** whether it is a part of what the file is about, as far as that can be told */
  readonly chosen: boolean
}

export interface OpenedImport {
  readonly importId: string
  readonly fileName: string
  readonly tables: readonly TableLine[]
  /** whether they are one list, parted by what stands over each */
  readonly together: boolean
  /** its pages are pictures: what is in it is known once models have read it, which goes on by itself */
  readonly scanned: boolean
  /** how many of its pages are pictures nobody here can read */
  readonly unread: number
}

/** which tables of which file, by their numbers from 0 */
export interface ChosenTables {
  readonly importId: string
  readonly tables: readonly number[]
}

/** a part of what some tables of a file come to as one list */
export interface ImportRows {
  readonly columns: readonly Omit<Column, 'key' | 'prime'>[]
  readonly total: number
  readonly from: number
  readonly rows: readonly (readonly string[])[]
}

export interface ImportingMethods {
  readonly prepareUpload: (
    as: Principal,
    file: { readonly fileName: string; readonly declaredMime: string; readonly size: bigint },
  ) => Effect.Effect<UploadTicket, AccessDenied | DictionaryImportRefused>
  /** the bytes are there: which tables are in them */
  readonly open: (
    as: Principal,
    reservationId: string,
  ) => Effect.Effect<OpenedImport, AccessDenied | DictionaryImportRefused>
  readonly importRows: (
    as: Principal,
    asked: ChosenTables & { readonly from: number },
  ) => Effect.Effect<ImportRows, DictionaryImportRefused>
  /** a dictionary of all that was chosen, or one of each table */
  readonly make: (
    as: Principal,
    input: {
      readonly orgNodeId: string
      readonly files: readonly ChosenTables[]
      readonly together: boolean
    },
  ) => Effect.Effect<
    {
      readonly dictionaryIds: readonly string[]
      /** how many of the files are read first, and become dictionaries after that */
      readonly reading: number
    },
    AccessDenied | DictionaryImportRefused | DictionaryRefused
  >
  /** reads one once more that could not be read */
  readonly readAgain: (
    as: Principal,
    importId: string,
  ) => Effect.Effect<void, AccessDenied | DictionaryNotFound>
  /** takes one away that is being read or could not be */
  readonly dropImport: (
    as: Principal,
    importId: string,
  ) => Effect.Effect<void, AccessDenied | DictionaryNotFound>
}

const gone = () => new DictionaryImportRefused({ reason: 'gone' })

const cellsOf = ({ heads, rows }: ReadTable) => rows.length * heads.length

/** the tables of a file with their heads taken off, and what somebody would choose of them */
const linesOf = (tables: readonly FoundTable[]) => {
  const read = tables.map((table) => readTable(table))
  const together = oneList(read)
  // the largest of several that are not one is the list, and the others say something about it
  const largest = read.reduce(
    (best, one, at) => (cellsOf(one) > cellsOf(read[best]!) ? at : best),
    0,
  )
  return {
    together,
    lines: read.map(({ name, pages, rows, heads }, at): TableLine => ({
      name,
      pages: pages ?? null,
      rows: rows.length,
      columns: heads,
      chosen: together || at === largest,
    })),
  }
}

/** the tables of a file that are named, in the order of the file */
const chosenOf = ({ tables }: OpenedFile, wanted: readonly number[]) =>
  tables.filter((_, at) => wanted.includes(at)).map((table) => readTable(table))

export const listFor = (tables: readonly ReadTable[], fileName: string) =>
  listOf(tables, fileName, columnKey)

/** what each of several lists is called that come out of one file by themselves */
export const apartName = (
  fileName: string,
  { name }: Pick<ReadTable, 'name'>,
  list: Pick<MadeList, 'name'>,
  at: number,
  many: number,
) => (many === 1 ? list.name : name === '' ? `${nameOfFile(fileName)} ${String(at + 1)}` : name)

/** a list with everything that stands in it, as a dictionary nobody has published */
export const writeList = Effect.fnUntraced(function* (
  tenantId: string,
  orgNodeId: string,
  { name, columns, rows }: MadeList,
  who: By,
  /** what somebody still has to decide about, by the row it is in */
  offered: ReadonlyMap<number, Cells> = new Map(),
) {
  if (columns.length > COLUMNS_MOST || rows.length > ROWS_MOST) {
    return yield* new DictionaryRefused({ reason: 'too-many' })
  }
  const draft: EditionRecord = yield* begin(tenantId, { orgNodeId, name, columns }, who)
  yield* writeRows(
    tenantId,
    draft,
    rows.map((cells, at) => ({
      key: null,
      position: at + 1,
      cells,
      offered: offered.get(at) ?? null,
    })),
    who,
  )
  yield* recount(tenantId, { id: draft.dictionaryId, currentEditionId: null }, draft, who)
  return draft
})

export const makeImporting = ({
  withDb,
  by,
  access,
  assisted,
  storage,
  documents,
}: LibraryContext): ImportingMethods => {
  const keepsSomething = (as: Principal) => withDb(access.requireReach(as))

  /** a file that is being read for a unit, or could not be, held for whoever keeps things there */
  const holdReading = Effect.fnUntraced(function* (as: Principal, importId: string) {
    yield* access.holdTenant(as.tenantId)
    const file = yield* readingFile(as.tenantId, importId)
    if (file === null) return yield* new DictionaryNotFound()
    yield* access.requireAt(as, file.orgNodeId)
    return file
  })

  return {
    prepareUpload: Effect.fn('Dictionaries.prepareUpload')(function* (as, file) {
      yield* keepsSomething(as)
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

    open: Effect.fn('Dictionaries.openFile')(function* (as, reservationId) {
      yield* keepsSomething(as)
      const file = yield* storage
        .completeUpload({ tenantId: as.tenantId, ownerUserId: as.userId, reservationId })
        .pipe(
          Effect.catchTags({
            STORAGE_RESERVATION_NOT_FOUND: gone,
            STORAGE_RESERVATION_INVALID: ({ reason }) => new DictionaryImportRefused({ reason }),
            STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
          }),
        )
      const bytes = yield* fileOf(storage, as.tenantId, file.id)
      if (bytes === null) return yield* gone()
      const opened = yield* openedWhole(documents, bytes)
      const pages = pagesIn(opened)
      const pictures = pages?.filter(({ unread }) => unread === true).length ?? 0
      // pages that are pictures are read by models, where the institution has any
      const scanned = pictures > 0 && (yield* withDb(assisted(as.tenantId)))
      const tables = scanned ? [] : tablesIn(opened)
      if (typeof tables === 'string') {
        return yield* new DictionaryImportRefused({
          reason: tables === 'no-table' && pictures > 0 ? 'scan' : tables,
        })
      }
      const { at, userId } = yield* by(as)
      const { id, fileName } = yield* withDb(
        db.query((k) =>
          k
            .insertInto('DictionaryImport')
            .values({
              tenantId: as.tenantId,
              dictionaryId: null,
              attachmentId: file.id,
              fileName: file.filename.slice(0, 255),
              ...(scanned ? { reading: 'held' } : { tables: jsonb([...tables]) }),
              ...(pages === null
                ? {}
                : {
                    pages: jsonb([...pages]),
                    pagesTotal: pages.length,
                    pagesRead: pages.length - pictures,
                  }),
              createdAt: at,
              createdBy: userId,
            })
            .returning(['id', 'fileName'])
            .executeTakeFirstOrThrow(),
        ),
      )
      if (scanned) {
        return { importId: id, fileName, tables: [], together: false, scanned, unread: 0 }
      }
      const { together, lines } = linesOf(tables)
      return { importId: id, fileName, tables: lines, together, scanned, unread: pictures }
    }),

    importRows: Effect.fn('Dictionaries.importRows')((as, { importId, tables, from }) =>
      withDb(
        Effect.gen(function* () {
          const [file] = yield* openedFiles(as, [importId])
          const chosen = file === undefined ? [] : chosenOf(file, tables)
          if (file === undefined || chosen.length === 0) return yield* gone()
          const { columns, rows } = listFor(chosen, file.fileName)
          return {
            columns: columns.map(({ key: _, prime: __, ...column }) => column),
            total: rows.length,
            from,
            rows: rows
              .slice(from, from + partSize(columns.length))
              .map((cells) => columns.map(({ key }) => cells[key] ?? '')),
          }
        }),
      ),
    ),

    make: Effect.fn('Dictionaries.make')(function* (as, { orgNodeId, files, together }) {
      yield* access.requireAt(as, orgNodeId)
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* access.holdTenant(tenantId)
            yield* access.requireAt(as, orgNodeId)
            const opened = yield* openedFiles(
              as,
              files.map(({ importId }) => importId),
            )
            const chosen = opened.map((file) => ({
              file,
              tables: chosenOf(file, files.find(({ importId }) => importId === file.id)!.tables),
            }))
            const all = chosen.flatMap(({ tables }) => tables)
            const who = yield* by(as)
            const held = yield* readFor(
              storage,
              as,
              files.map(({ importId }) => importId),
              orgNodeId,
            )
            if (opened.length + held < files.length || all.length + held === 0) return yield* gone()
            if (all.length === 0) return { dictionaryIds: [], reading: held }
            if (together) {
              const draft = yield* writeList(
                tenantId,
                orgNodeId,
                listFor(all, opened[0]!.fileName),
                who,
              )
              for (const { file, tables } of chosen) {
                if (tables.length > 0) yield* takeFile(storage, as, file, [draft], who.at)
              }
              return { dictionaryIds: [draft.dictionaryId], reading: held }
            }
            const made: string[] = []
            for (const { file, tables } of chosen) {
              const drafts = yield* Effect.forEach(tables, (table, at) => {
                const list = listFor([table], file.fileName)
                const name = apartName(file.fileName, table, list, at, tables.length)
                return writeList(tenantId, orgNodeId, { ...list, name: name.slice(0, 255) }, who)
              })
              yield* takeFile(storage, as, file, drafts, who.at)
              made.push(...drafts.map(({ dictionaryId }) => dictionaryId))
            }
            return { dictionaryIds: made, reading: held }
          }),
        ),
      )
    }),

    readAgain: Effect.fn('Dictionaries.readAgain')((as, importId) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const file = yield* holdReading(as, importId)
            if (file.reading === 'unreadable') yield* waitsAgain(as.tenantId, importId)
          }),
        ),
      ),
    ),

    dropImport: Effect.fn('Dictionaries.dropImport')((as, importId) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { attachmentId } = yield* holdReading(as, importId)
            yield* dropReading(storage, as.tenantId, importId, attachmentId)
          }),
        ),
      ),
    ),
  }
}
