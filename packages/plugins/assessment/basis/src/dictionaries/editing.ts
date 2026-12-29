import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { LibraryContext } from '../charters/context.ts'
import { DictionaryChanged, DictionaryNotFound, DictionaryRefused } from '../errors.ts'
import type { DictionaryAccess } from './access.ts'
import { type Cells, type Column, type ColumnKind, COLUMNS_MOST, ROWS_MOST } from './columns.ts'
import {
  addDictionary,
  addEdition,
  type By,
  changeDictionary,
  changeEdition,
  copyFiles,
  copyRows,
  type EditionRecord,
  editionOf,
  offerTo,
  removeRows,
  rowsByKey,
  sameRow,
  writeRows,
} from './db.ts'
import { type Counts, draftFor, recount } from './draft.ts'
import { openedFiles, takeFile } from './files.ts'

// A dictionary written by hand. What somebody does to it stays on their page
// until they save it, and is then written into the edition nobody has
// published yet, all of it or in parts that follow each other.

type Refusal = AccessDenied | DictionaryNotFound

export interface ColumnWish {
  /** what its cells are kept under, given by whoever made it */
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  readonly prime: boolean
  readonly options?: readonly string[] | undefined
}

/** a row as it is to be: one that is there already, or one that is new under its key */
export interface RowWish {
  readonly key: string
  readonly position: number
  /** every cell with something in it */
  readonly cells: Cells
  /** what is left to decide about it; missing for nothing */
  readonly offered?: Cells | undefined
}

export interface Saving {
  /** the edition the page was read from, and how often it had been saved by then */
  readonly editionId: string
  readonly revision: number
  /** the columns as they are to be, in their order; missing where none was touched */
  readonly columns?: readonly ColumnWish[] | undefined
  readonly rows: readonly RowWish[]
  readonly removed: readonly string[]
  /** the files something on the page was taken from */
  readonly imports: readonly string[]
}

/** what the dictionary comes to, and what the next saving of it goes by */
export interface Saved extends Counts {
  readonly editionId: string
  readonly revision: number
}

export interface EditingMethods {
  readonly create: (
    as: Principal,
    input: {
      readonly orgNodeId: string
      readonly name: string
      /** what its first columns are called, the first of which tells its rows apart */
      readonly columns: readonly string[]
    },
  ) => Effect.Effect<{ readonly dictionaryId: string }, AccessDenied>
  readonly rename: (as: Principal, id: string, name: string) => Effect.Effect<void, Refusal>
  readonly save: (
    as: Principal,
    id: string,
    input: Saving,
  ) => Effect.Effect<Saved, Refusal | DictionaryChanged | DictionaryRefused | BadRequest>
  /** the same list again under another name, as it was saved last and published by nobody */
  readonly copy: (
    as: Principal,
    id: string,
    input: { readonly orgNodeId: string; readonly name: string; readonly editionId: string },
  ) => Effect.Effect<Saved & { readonly dictionaryId: string }, Refusal>
}

export const columnKey = () => randomUUID().slice(0, 8)

/** cells of columns there are, without the empty ones */
const written = (columns: readonly Column[], cells: Cells) => {
  const known = new Set(columns.map(({ key }) => key))
  if (Object.keys(cells).some((key) => !known.has(key))) {
    return Effect.fail(new BadRequest({ message: 'a cell is of no column of this dictionary' }))
  }
  return Effect.succeed(
    Object.fromEntries(
      Object.entries(cells).flatMap(([key, cell]) =>
        cell.trim() === '' ? [] : [[key, cell.trim()] as const],
      ),
    ) as Cells,
  )
}

const empty = (cells: Cells) => Object.keys(cells).length === 0

/** a new dictionary with nothing in it yet but its columns, as an edition nobody has published */
export const begin = Effect.fnUntraced(function* (
  tenantId: string,
  {
    orgNodeId,
    name,
    columns,
  }: { readonly orgNodeId: string; readonly name: string; readonly columns: readonly Column[] },
  who: By,
) {
  const dictionaryId = yield* addDictionary(tenantId, { orgNodeId, name }, who)
  const draft = yield* addEdition(
    tenantId,
    { dictionaryId, number: 1, name, columns, rows: 0, repeated: 0, revision: 1 },
    who,
  )
  yield* changeDictionary(tenantId, dictionaryId, { draftEditionId: draft.id }, who)
  return draft
})

const columnsOfWishes = (wishes: readonly ColumnWish[]): readonly Column[] =>
  wishes.map(({ key, name, kind, prime, options }) => ({
    key,
    name: name.trim(),
    kind,
    prime,
    ...(kind === 'choice'
      ? { options: [...new Set((options ?? []).map((one) => one.trim()).filter(Boolean))] }
      : {}),
  }))

export const makeEditing = (
  { withDb, by, access, storage }: LibraryContext,
  { hold, seen }: DictionaryAccess,
): EditingMethods => ({
  create: Effect.fn('Dictionaries.create')(function* (as, { orgNodeId, name, columns }) {
    yield* access.requireAt(as, orgNodeId)
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* access.holdTenant(as.tenantId)
          yield* access.requireAt(as, orgNodeId)
          const { dictionaryId } = yield* begin(
            as.tenantId,
            {
              orgNodeId,
              name: name.trim(),
              columns: columns.map((column, at) => ({
                key: columnKey(),
                name: column.trim(),
                kind: 'text',
                prime: at === 0,
              })),
            },
            yield* by(as),
          )
          return { dictionaryId }
        }),
      ),
    )
  }),

  rename: Effect.fn('Dictionaries.rename')((as, id, name) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const dictionary = yield* hold(as, id)
          if (dictionary.name === name.trim()) return
          yield* changeDictionary(as.tenantId, id, { name: name.trim() }, yield* by(as))
        }),
      ),
    ),
  ),

  save: Effect.fn('Dictionaries.save')((as, id, input) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { tenantId } = as
          const dictionary = yield* hold(as, id)
          const who = yield* by(as)
          const draft = yield* draftFor(tenantId, dictionary, who)
          // the first change of what is in force is made to that, and begins the draft
          const from = dictionary.draftEditionId ?? dictionary.currentEditionId
          if (input.editionId !== from || input.revision !== draft.revision) {
            return yield* new DictionaryChanged()
          }
          const columns =
            input.columns === undefined ? draft.columns : columnsOfWishes(input.columns)
          if (columns.length > COLUMNS_MOST) {
            return yield* new DictionaryRefused({ reason: 'too-many' })
          }
          if (!columns.some(({ prime }) => prime)) {
            return yield* new DictionaryRefused({ reason: 'no-key' })
          }
          if (new Set(columns.map(({ key }) => key)).size !== columns.length) {
            return yield* new BadRequest({ message: 'two columns are kept under one key' })
          }
          const wishes = yield* Effect.forEach(input.rows, (row) =>
            Effect.gen(function* () {
              const offered = yield* written(columns, row.offered ?? {})
              return {
                key: row.key,
                position: row.position,
                cells: yield* written(columns, row.cells),
                offered: empty(offered) ? null : offered,
              }
            }),
          )
          if (new Set(wishes.map(({ key }) => key)).size !== wishes.length) {
            return yield* new BadRequest({ message: 'two rows are kept under one key' })
          }
          // a row that says nothing is none
          const removed = new Set([
            ...input.removed,
            ...wishes.flatMap(({ key, cells }) => (empty(cells) ? [key] : [])),
          ])
          yield* removeRows(tenantId, draft, [...removed])
          const kept = wishes.filter(({ key }) => !removed.has(key))
          const there = new Map(
            (yield* rowsByKey(
              tenantId,
              draft,
              kept.map(({ key }) => key),
            )).map((row) => [row.key, row]),
          )
          const same = (row: (typeof kept)[number]) => {
            const now = there.get(row.key)
            return now !== undefined && sameRow(now, row)
          }
          // what is only decided about a row, or left to decide, makes no other row of it
          yield* offerTo(
            tenantId,
            draft,
            kept.filter(
              (row) => same(row) && (row.offered !== null || there.get(row.key)!.offered !== null),
            ),
          )
          yield* writeRows(
            tenantId,
            draft,
            kept.filter((row) => !same(row)),
            who,
          )
          const revision = draft.revision + 1
          const altered: EditionRecord = { ...draft, columns, revision }
          yield* changeEdition(
            tenantId,
            draft.id,
            { revision, ...(input.columns === undefined ? {} : { columns }) },
            who,
          )
          for (const file of yield* openedFiles(as, input.imports)) {
            yield* takeFile(storage, as, file, [draft], who.at)
          }
          const counts = yield* recount(tenantId, dictionary, altered, who)
          if (counts.rows > ROWS_MOST) return yield* new DictionaryRefused({ reason: 'too-many' })
          return { ...counts, editionId: draft.id, revision }
        }),
      ),
    ),
  ),

  copy: Effect.fn('Dictionaries.copy')((as, id, { orgNodeId, name, editionId }) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { tenantId } = as
          yield* access.holdTenant(tenantId)
          const { keeps, dictionary } = yield* seen(as, id)
          yield* access.requireAt(as, orgNodeId)
          const from = yield* editionOf(tenantId, editionId)
          const readable =
            from !== null &&
            from.dictionaryId === dictionary.id &&
            (keeps || from.state !== 'draft')
          if (!readable) return yield* new DictionaryNotFound()
          const who = yield* by(as)
          const draft = yield* begin(
            tenantId,
            { orgNodeId, name: name.trim(), columns: from.columns },
            who,
          )
          yield* copyRows(tenantId, from, draft, who)
          yield* copyFiles(tenantId, from, draft, who)
          const counts = yield* recount(
            tenantId,
            { id: draft.dictionaryId, currentEditionId: null },
            draft,
            who,
          )
          return {
            ...counts,
            dictionaryId: draft.dictionaryId,
            editionId: draft.id,
            revision: draft.revision,
          }
        }),
      ),
    ),
  ),
})
