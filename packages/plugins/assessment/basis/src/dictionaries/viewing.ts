import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { shelf } from '../charters/access.ts'
import type { LibraryContext } from '../charters/context.ts'
import { DictionaryNotFound } from '../errors.ts'
import type { DictionaryAccess } from './access.ts'
import {
  type Cells,
  type Column,
  grouped,
  nameColumn,
  nameIn,
  plainName,
  readCells,
} from './columns.ts'
import {
  columnsOf,
  countDifferences,
  countRows,
  type DictionaryRecord,
  differencesOf,
  type EditionRecord,
  editionOf,
  editionsOf,
  filesOf,
  namesOf,
  pageOfRows,
  type RowRecord,
  rowsByKey,
} from './db.ts'
import {
  type Asked,
  type DictionariesOverview,
  type DictionaryLine,
  listDictionaries,
  overviewOf,
  type Paged,
  usesOf,
  windowOf,
} from './library.ts'

// A dictionary as whoever may read it sees it: its keepers what is being
// changed, with what is new in it, and everybody else what is in force.

export interface EditionView extends Omit<EditionRecord, 'dictionaryId' | 'publishedBy'> {
  /** what the files were called that were brought into it, in their order */
  readonly files: readonly string[]
  /** who published it, as they are called now */
  readonly publishedBy: string | null
}

export interface DictionaryDetail {
  readonly dictionary: DictionaryRecord
  readonly unit: { readonly id: string; readonly name: string }
  /** whether the reader keeps it, or it only comes to them */
  readonly keeps: boolean
  readonly current: EditionView | null
  /** what is being changed; nobody but its keepers is told of it */
  readonly draft: EditionView | null
  /** every edition that was published, the newest first */
  readonly editions: readonly EditionView[]
  readonly updatedBy: string | null
  readonly uses: number
  readonly shares: number
}

export interface RowView {
  readonly key: string
  readonly number: number
  readonly revision: number
  /** as its columns read it */
  readonly cells: Cells
  /** the columns whose cell is not what the column is for */
  readonly odd: readonly string[]
  /** what is different of it from what is in force; null where nothing is */
  readonly change: 'added' | 'changed' | null
}

export interface Repeated {
  readonly name: string
  /** whether its rows say the same */
  readonly same: boolean
  readonly rows: readonly RowView[]
}

interface InColumns {
  readonly columns: readonly Column[]
}

type Uses = Effect.Success<ReturnType<typeof usesOf>>

export interface ViewingMethods {
  readonly overview: (as: Principal) => Effect.Effect<DictionariesOverview, AccessDenied>
  readonly list: (
    as: Principal,
    asked: Asked & {
      readonly unit?: string | undefined
      readonly offered?: boolean | undefined
      readonly search?: string | undefined
    },
  ) => Effect.Effect<Paged<DictionaryLine>, AccessDenied>
  readonly detail: (
    as: Principal,
    id: string,
  ) => Effect.Effect<DictionaryDetail, DictionaryNotFound>
  /** a page of its rows: of the edition that is named, or the one the reader works with */
  readonly rows: (
    as: Principal,
    id: string,
    asked: Asked & { readonly edition?: string | undefined; readonly search?: string | undefined },
  ) => Effect.Effect<Paged<RowView> & InColumns, DictionaryNotFound>
  /** the names that stand on more than one row, and those rows */
  readonly repeated: (
    as: Principal,
    id: string,
    asked: Asked,
  ) => Effect.Effect<Paged<Repeated> & InColumns, DictionaryNotFound>
  /** what is different between two editions, row by row */
  readonly compare: (
    as: Principal,
    id: string,
    asked: Asked & { readonly from: string; readonly to: string },
  ) => Effect.Effect<
    Paged<{ readonly key: string; readonly was: Cells | null; readonly now: Cells | null }> & {
      readonly from: readonly Column[]
      readonly to: readonly Column[]
      readonly added: number
      readonly removed: number
      readonly changed: number
    },
    DictionaryNotFound
  >
  readonly uses: (as: Principal, id: string) => Effect.Effect<Uses, DictionaryNotFound>
}

/** rows with what is new in them, which is only said while it can be taken back */
const viewsOf = (
  tenantId: string,
  edition: EditionRecord,
  rows: readonly RowRecord[],
): Effect.Effect<readonly RowView[], Effect.Error<ReturnType<typeof rowsByKey>>, Orm> =>
  Effect.gen(function* () {
    const fresh =
      edition.state === 'draft' && edition.number > 1
        ? rows.filter(({ since }) => since === edition.number).map(({ key }) => key)
        : []
    const before = { dictionaryId: edition.dictionaryId, number: edition.number - 1 }
    const were = new Set((yield* rowsByKey(tenantId, before, fresh)).map(({ key }) => key))
    const added = new Set(fresh.filter((key) => !were.has(key)))
    return rows.map(({ key, number, revision, cells }): RowView => ({
      key,
      number,
      revision,
      ...readCells(edition.columns, cells),
      change: added.has(key) ? 'added' : were.has(key) ? 'changed' : null,
    }))
  })

/** whether two rows of one name say the same; the name itself may be written in two ways */
const sameSaid = (columns: readonly Column[], one: Cells, other: Cells): boolean =>
  columns.every(({ key, role }) => role === 'name' || (one[key] ?? '') === (other[key] ?? ''))

export const makeViewing = (
  { withDb, access }: LibraryContext,
  { seen }: DictionaryAccess,
): ViewingMethods => {
  /** an edition as somebody may read it: one nobody published is its keepers' alone */
  const readable = Effect.fnUntraced(function* (as: Principal, id: string, editionId?: string) {
    const { dictionary, keeps } = yield* seen(as, id)
    const usual = (keeps ? dictionary.draftEditionId : null) ?? dictionary.currentEditionId
    const wanted = editionId ?? usual
    const edition = wanted === null ? null : yield* editionOf(as.tenantId, wanted)
    if (edition === null || edition.dictionaryId !== id || (edition.state === 'draft' && !keeps)) {
      return yield* new DictionaryNotFound()
    }
    return edition
  })

  return {
    overview: Effect.fn('Dictionaries.overviewFor')((as) =>
      withDb(Effect.flatMap(access.requireReach(as), (scope) => overviewOf(as.tenantId, scope))),
    ),

    list: Effect.fn('Dictionaries.listFor')((as, asked) =>
      withDb(
        Effect.flatMap(access.requireReach(as), (scope) =>
          listDictionaries(as.tenantId, scope, asked),
        ),
      ),
    ),

    detail: Effect.fn('Dictionaries.detail')((as, id) =>
      withDb(
        Effect.gen(function* () {
          const { dictionary, unit, keeps } = yield* seen(as, id)
          const all = yield* editionsOf(as.tenantId, id)
          const names = yield* namesOf(as.tenantId, [
            dictionary.updatedBy,
            ...all.flatMap(({ publishedBy }) => (publishedBy === null ? [] : [publishedBy])),
          ])
          const files = yield* filesOf(as.tenantId, id)
          const view = ({ dictionaryId: _, publishedBy, ...edition }: EditionRecord) => ({
            ...edition,
            files: files.flatMap((file) =>
              file.appliedTo === edition.number ? [file.fileName] : [],
            ),
            publishedBy: publishedBy === null ? null : (names.get(publishedBy) ?? null),
          })
          const find = (editionId: string | null) => {
            const edition = all.find((one) => one.id === editionId)
            return edition === undefined ? null : view(edition)
          }
          const uses = yield* usesOf(as.tenantId, id)
          const shares = yield* shelf.query((k) =>
            k
              .selectFrom('DictionaryShare')
              .select((eb) => eb.fn.countAll<string>().as('many'))
              .where('tenantId', '=', as.tenantId)
              .where('dictionaryId', '=', id)
              .executeTakeFirst(),
          )
          return {
            dictionary: keeps ? dictionary : { ...dictionary, draftEditionId: null },
            unit,
            keeps,
            current: find(dictionary.currentEditionId),
            draft: keeps ? find(dictionary.draftEditionId) : null,
            editions: all.filter(({ state }) => state !== 'draft').map(view),
            updatedBy: names.get(dictionary.updatedBy) ?? null,
            uses: uses.length,
            shares: Number(shares?.many ?? 0),
          } satisfies DictionaryDetail
        }),
      ),
    ),

    rows: Effect.fn('Dictionaries.rows')((as, id, asked) =>
      withDb(
        Effect.gen(function* () {
          const edition = yield* readable(as, id, asked.edition)
          const search = asked.search?.trim() ?? ''
          const total = yield* countRows(as.tenantId, edition, search)
          const { page, offset, size } = windowOf(asked, total)
          const rows = yield* pageOfRows(as.tenantId, edition, { search, limit: size, offset })
          return {
            columns: edition.columns,
            items: yield* viewsOf(as.tenantId, edition, rows),
            total,
            page,
            pageSize: size,
          }
        }),
      ),
    ),

    repeated: Effect.fn('Dictionaries.repeated')((as, id, asked) =>
      withDb(
        Effect.gen(function* () {
          const edition = yield* readable(as, id)
          const { columns } = edition
          const named = yield* columnsOf(as.tenantId, edition, [nameColumn(columns)?.key ?? ''])
          const groups = [...grouped(named, ({ said }) => plainName(said[0]!))].flatMap(
            ([name, rows]) => (name === '' || rows.length < 2 ? [] : [rows]),
          )
          const { page, offset, size } = windowOf(asked, groups.length)
          const shown = groups.slice(offset, offset + size)
          const number = new Map(shown.flat().map((row) => [row.key, row.number]))
          const rows = yield* rowsByKey(as.tenantId, edition, [...number.keys()])
          const views = yield* viewsOf(
            as.tenantId,
            edition,
            rows.map((row) => ({ ...row, number: number.get(row.key)! })),
          )
          const byKey = new Map(views.map((row) => [row.key, row]))
          return {
            columns,
            items: shown.map((group): Repeated => {
              const [first, ...others] = group.map(({ key }) => byKey.get(key)!)
              return {
                name: nameIn(columns, first!.cells),
                same: others.every((row) => sameSaid(columns, row.cells, first!.cells)),
                rows: [first!, ...others],
              }
            }),
            total: groups.length,
            page,
            pageSize: size,
          }
        }),
      ),
    ),

    compare: Effect.fn('Dictionaries.compare')((as, id, asked) =>
      withDb(
        Effect.gen(function* () {
          const from = yield* readable(as, id, asked.from)
          const to = yield* readable(as, id, asked.to)
          if (from.number > to.number) return yield* new DictionaryNotFound()
          const counts = yield* countDifferences(as.tenantId, id, from.number, to.number)
          const total = counts.added + counts.removed + counts.changed
          const { page, offset, size } = windowOf(asked, total)
          const rows = yield* differencesOf(as.tenantId, id, {
            from: from.number,
            to: to.number,
            limit: size,
            offset,
          })
          const readAs = (columns: readonly Column[], cells: Cells | null) =>
            cells === null ? null : readCells(columns, cells).cells
          return {
            ...counts,
            from: from.columns,
            to: to.columns,
            items: rows.map(({ key, was, now }) => ({
              key,
              was: readAs(from.columns, was),
              now: readAs(to.columns, now),
            })),
            total,
            page,
            pageSize: size,
          }
        }),
      ),
    ),

    uses: Effect.fn('Dictionaries.uses')((as, id) =>
      withDb(Effect.flatMap(seen(as, id), () => usesOf(as.tenantId, id))),
    ),
  }
}
