import { Effect } from 'effect'
import type { AssessmentConfigurationAccess } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { shelf } from '../charters/access.ts'
import type { Order, Within } from '../charters/library.ts'
import type { LibraryContext } from '../charters/context.ts'
import { DictionaryNotFound } from '../errors.ts'
import { type Use, type UsesSeen, usesSeen } from '../uses.ts'
import type { DictionaryAccess } from './access.ts'
import { type Cells, type Column, readCells } from './columns.ts'
import {
  countDifferences,
  countRows,
  type DictionaryRecord,
  differencesOf,
  type EditionRecord,
  editionsOf,
  filesOf,
  namesOf,
  pageOfRows,
  rowsByKey,
} from './db.ts'
import {
  type Asked,
  type DictionariesOverview,
  type DictionaryLine,
  listDictionaries,
  listPending,
  overviewOf,
  type Paged,
  type PendingDictionary,
  usesOf,
  windowOf,
} from './library.ts'

// A dictionary as whoever may read it sees it: its keepers what is being
// changed, with what is new in it, and everybody else what is in force.

/** a file that was brought into a dictionary */
export interface SourceFile {
  readonly name: string
  /** the file itself, for whoever keeps the dictionary and may have it */
  readonly file: {
    readonly id: string
    readonly size: number
    /** it has pages that can be looked at beside the rows */
    readonly paged: boolean
    /** its pages were pictures, and models read them */
    readonly read: boolean
  } | null
}

export interface EditionView extends Omit<EditionRecord, 'dictionaryId' | 'publishedBy'> {
  /** the files that were brought into it, in their order */
  readonly files: readonly SourceFile[]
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

/** a row as whoever writes in it has it: what was written into its cells, and nothing made of that */
export interface SheetLine {
  readonly key: string
  readonly position: number
  readonly cells: Cells
  /** what a file has otherwise, which somebody still has to decide about */
  readonly offered?: Cells
  /** what it says in the edition in force, where that is not the same; null where it is not in it */
  readonly was?: Cells | null
}

/** a stretch of an edition from one row on */
export interface SheetPart {
  readonly edition: Pick<EditionRecord, 'id' | 'number' | 'state' | 'revision'>
  readonly columns: readonly Column[]
  readonly total: number
  /** how many rows of the edition in force are not in it any more */
  readonly removed: number
  readonly from: number
  readonly rows: readonly SheetLine[]
}

/** as many cells as go with one answer, and as many rows of few columns */
const PART_CELLS = 40_000
const PART_ROWS = 2_000

/** how many rows of as many columns are read at once */
export const partSize = (columns: number): number =>
  Math.min(PART_ROWS, Math.max(1, Math.floor(PART_CELLS / Math.max(1, columns))))

type Uses = UsesSeen<Use>

export interface ViewingMethods {
  readonly overview: (as: Principal) => Effect.Effect<DictionariesOverview, AccessDenied>
  readonly list: (
    as: Principal,
    asked: Asked &
      Within & { readonly search?: string | undefined; readonly order?: Order | undefined },
  ) => Effect.Effect<Paged<DictionaryLine>, AccessDenied>
  /** what nobody has published yet */
  readonly pending: (
    as: Principal,
    asked: Asked & { readonly search?: string | undefined; readonly order?: Order | undefined },
  ) => Effect.Effect<Paged<PendingDictionary>, AccessDenied>
  readonly detail: (
    as: Principal,
    id: string,
  ) => Effect.Effect<DictionaryDetail, DictionaryNotFound>
  /**
   * Its rows from one on, as many as are read at once: of the edition that is
   * named, or the one the reader works with.
   */
  readonly sheet: (
    as: Principal,
    id: string,
    asked: { readonly edition?: string | undefined; readonly from: number },
  ) => Effect.Effect<SheetPart, DictionaryNotFound>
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

export const makeViewing = (
  { withDb, access, storage }: LibraryContext,
  { seen, readable }: DictionaryAccess,
  rounds: AssessmentConfigurationAccess['Service'],
): ViewingMethods => {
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

    pending: Effect.fn('Dictionaries.pendingFor')((as, asked) =>
      withDb(
        Effect.flatMap(access.requireReach(as), (scope) => listPending(as.tenantId, scope, asked)),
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
          const sizes = new Map(
            (keeps
              ? yield* storage.metadataMany({
                  tenantId: as.tenantId,
                  attachmentIds: [...new Set(files.map(({ attachmentId }) => attachmentId))],
                })
              : []
            ).map((one) => [one.id, Number(one.size)]),
          )
          const view = ({ dictionaryId: _, publishedBy, ...edition }: EditionRecord) => ({
            ...edition,
            files: files.flatMap(
              ({ appliedTo, fileName, attachmentId, paged, read }): SourceFile[] => {
                if (appliedTo !== edition.number) return []
                const size = sizes.get(attachmentId)
                return [
                  {
                    name: fileName,
                    file: size === undefined ? null : { id: attachmentId, size, paged, read },
                  },
                ]
              },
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

    sheet: Effect.fn('Dictionaries.sheet')((as, id, asked) =>
      withDb(
        Effect.gen(function* () {
          const { tenantId } = as
          const edition = yield* readable(as, id, asked.edition)
          const { number, state, revision, columns } = edition
          const total = yield* countRows(tenantId, edition, '')
          const limit = partSize(columns.length)
          const rows = yield* pageOfRows(tenantId, edition, {
            search: '',
            limit,
            offset: asked.from,
          })
          // what is new in it is only said while it can be taken back
          const open = state === 'draft' && number > 1
          const before = { dictionaryId: id, number: number - 1 }
          const fresh = open ? rows.filter(({ since }) => since === number) : []
          const were = new Map(
            (yield* rowsByKey(
              tenantId,
              before,
              fresh.map(({ key }) => key),
            )).map((row) => [row.key, row.cells]),
          )
          const removed = open
            ? (yield* countDifferences(tenantId, id, number - 1, number)).removed
            : 0
          return {
            edition: { id: edition.id, number, state, revision },
            columns,
            total,
            removed,
            from: asked.from,
            rows: rows.map(({ key, position, cells, offered, since }): SheetLine => ({
              key,
              position,
              cells,
              ...(state === 'draft' && offered !== null ? { offered } : {}),
              ...(open && since === number ? { was: were.get(key) ?? null } : {}),
            })),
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
      withDb(
        Effect.gen(function* () {
          yield* seen(as, id)
          return yield* usesSeen(rounds, as, yield* usesOf(as.tenantId, id))
        }),
      ),
    ),
  }
}
