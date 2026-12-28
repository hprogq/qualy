import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { LibraryContext } from '../charters/context.ts'
import { DictionaryChanged, type DictionaryNotFound, DictionaryRefused } from '../errors.ts'
import type { DictionaryAccess } from './access.ts'
import {
  type Cells,
  type Column,
  type ColumnKind,
  type ColumnRole,
  COLUMNS_MOST,
  namesIn,
  ROWS_MOST,
} from './columns.ts'
import {
  addDictionary,
  addEdition,
  type By,
  changeDictionary,
  changeEdition,
  type DictionaryRecord,
  type EditionRecord,
  keysAfter,
  lastPosition,
  removeRows,
  rowsByKey,
  writeRows,
} from './db.ts'
import { type Counts, draftFor, recount } from './draft.ts'

// A dictionary written by hand: its columns, and its rows cell by cell. All
// of it goes into the edition nobody has published yet.

type Refusal = AccessDenied | DictionaryNotFound

export interface ColumnWish {
  /** one that is there already, whatever it is called now */
  readonly key?: string | undefined
  readonly name: string
  readonly kind: ColumnKind
  readonly role: ColumnRole | null
  readonly options?: readonly string[] | undefined
}

/** what the dictionary comes to after a change, for whoever goes on with it */
export interface After extends Counts {
  readonly editionId: string
}

export interface EditingMethods {
  readonly create: (
    as: Principal,
    input: { readonly orgNodeId: string; readonly name: string; readonly nameColumn: string },
  ) => Effect.Effect<{ readonly dictionaryId: string }, AccessDenied>
  readonly rename: (as: Principal, id: string, name: string) => Effect.Effect<void, Refusal>
  /** the columns as they are to be, in their order */
  readonly setColumns: (
    as: Principal,
    id: string,
    revision: number,
    columns: readonly ColumnWish[],
  ) => Effect.Effect<
    After & { readonly columns: readonly Column[]; readonly revision: number },
    Refusal | DictionaryChanged | DictionaryRefused | BadRequest
  >
  readonly addRows: (
    as: Principal,
    id: string,
    rows: readonly Cells[],
  ) => Effect.Effect<
    After & { readonly keys: readonly string[] },
    Refusal | DictionaryRefused | BadRequest
  >
  /** the cells that are named and no others; one with nothing in it is emptied */
  readonly changeRow: (
    as: Principal,
    id: string,
    key: string,
    input: { readonly revision: number; readonly cells: Cells },
  ) => Effect.Effect<
    After & { readonly revision: number },
    Refusal | DictionaryChanged | BadRequest
  >
  readonly removeRows: (
    as: Principal,
    id: string,
    keys: readonly string[],
  ) => Effect.Effect<After, Refusal>
  /** several rows as one, in the place of the first of them */
  readonly mergeRows: (
    as: Principal,
    id: string,
    input: { readonly keys: readonly string[]; readonly cells?: Cells | undefined },
  ) => Effect.Effect<After & { readonly key: string }, Refusal | DictionaryChanged | BadRequest>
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

/** what several rows say together: the first that says anything, and every other name */
export const mergedCells = (columns: readonly Column[], rows: readonly Cells[]): Cells =>
  Object.fromEntries(
    columns.flatMap(({ key, role }) => {
      const said = rows.map((cells) => cells[key] ?? '').filter((cell) => cell !== '')
      if (said.length === 0) return []
      const cell =
        role === 'other-names' ? [...new Set(said.flatMap(namesIn))].join('、') : said[0]!
      return [[key, cell] as const]
    }),
  )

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

export const makeEditing = (
  { withDb, by, access }: LibraryContext,
  { hold }: DictionaryAccess,
): EditingMethods => {
  /** a change of a dictionary, with what it comes to written down after it */
  const onDraft = <A extends object, E>(
    as: Principal,
    id: string,
    work: (
      draft: EditionRecord,
      by: By,
      dictionary: DictionaryRecord,
    ) => Effect.Effect<A & { readonly draft?: EditionRecord }, E, Orm>,
  ) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const dictionary = yield* hold(as, id)
          const who = yield* by(as)
          const draft = yield* draftFor(as.tenantId, dictionary, who)
          const { draft: altered = draft, ...done } = yield* work(draft, who, dictionary)
          const counts = yield* recount(as.tenantId, dictionary, altered, who)
          return { ...done, ...counts, editionId: draft.id }
        }),
      ),
    ) as Effect.Effect<Omit<A, 'draft'> & After, Exclude<E, QueryFailed> | Refusal>

  return {
    create: Effect.fn('Dictionaries.create')(function* (as, { orgNodeId, name, nameColumn }) {
      yield* access.requireAt(as, orgNodeId)
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* access.holdTenant(as.tenantId)
            yield* access.requireAt(as, orgNodeId)
            const names: Column = {
              key: columnKey(),
              name: nameColumn.trim(),
              kind: 'text',
              role: 'name',
            }
            const { dictionaryId } = yield* begin(
              as.tenantId,
              { orgNodeId, name: name.trim(), columns: [names] },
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

    setColumns: Effect.fn('Dictionaries.setColumns')((as, id, revision, wishes) =>
      onDraft(as, id, (draft, who) =>
        Effect.gen(function* () {
          if (draft.revision !== revision) return yield* new DictionaryChanged()
          if (wishes.length > COLUMNS_MOST) {
            return yield* new DictionaryRefused({ reason: 'too-many' })
          }
          if (wishes.filter(({ role }) => role === 'name').length !== 1) {
            return yield* new DictionaryRefused({ reason: 'one-name' })
          }
          const known = new Set(draft.columns.map(({ key }) => key))
          const named = wishes.flatMap(({ key }) => (key === undefined ? [] : [key]))
          if (new Set(named).size !== named.length || named.some((key) => !known.has(key))) {
            return yield* new BadRequest({ message: 'a column is not one of this dictionary' })
          }
          const columns = wishes.map(({ key, name, kind, role, options }): Column => ({
            key: key ?? columnKey(),
            name: name.trim(),
            // what somebody is called is words, and nothing else
            kind: role === null ? kind : 'text',
            role,
            ...(kind === 'choice' && role === null
              ? { options: [...new Set((options ?? []).map((one) => one.trim()).filter(Boolean))] }
              : {}),
          }))
          yield* changeEdition(as.tenantId, draft.id, { columns }, who)
          return {
            columns,
            revision: draft.revision + 1,
            draft: { ...draft, columns, revision: draft.revision + 1 },
          }
        }),
      ),
    ),

    addRows: Effect.fn('Dictionaries.addRows')((as, id, rows) =>
      onDraft(as, id, (draft, who) =>
        Effect.gen(function* () {
          if (draft.rows + rows.length > ROWS_MOST) {
            return yield* new DictionaryRefused({ reason: 'too-many' })
          }
          const cells = yield* Effect.forEach(rows, (row) => written(draft.columns, row))
          const last = yield* lastPosition(as.tenantId, draft)
          yield* writeRows(
            as.tenantId,
            draft,
            cells
              // a row that says nothing is none
              .filter((row) => Object.keys(row).length > 0)
              .map((row, n) => ({ key: null, position: last + n + 1, revision: 1, cells: row })),
            who,
          )
          return { keys: yield* keysAfter(as.tenantId, draft, last) }
        }),
      ),
    ),

    changeRow: Effect.fn('Dictionaries.changeRow')((as, id, key, { revision, cells }) =>
      onDraft(as, id, (draft, who) =>
        Effect.gen(function* () {
          const [row] = yield* rowsByKey(as.tenantId, draft, [key])
          if (row === undefined || row.revision !== revision) return yield* new DictionaryChanged()
          yield* written(draft.columns, cells)
          const next = Object.fromEntries(
            Object.entries({ ...row.cells, ...cells }).flatMap(([column, cell]) =>
              cell.trim() === '' ? [] : [[column, cell.trim()] as const],
            ),
          )
          const after = row.revision + 1
          yield* writeRows(
            as.tenantId,
            draft,
            [{ key, position: row.position, revision: after, cells: next }],
            who,
          )
          const [now] = yield* rowsByKey(as.tenantId, draft, [key])
          return { revision: now?.revision ?? after }
        }),
      ),
    ),

    removeRows: Effect.fn('Dictionaries.removeRows')((as, id, keys) =>
      onDraft(as, id, (draft) => Effect.as(removeRows(as.tenantId, draft, [...new Set(keys)]), {})),
    ),

    mergeRows: Effect.fn('Dictionaries.mergeRows')((as, id, { keys, cells }) =>
      onDraft(as, id, (draft, who) =>
        Effect.gen(function* () {
          const wanted = [...new Set(keys)]
          const rows = yield* rowsByKey(as.tenantId, draft, wanted)
          if (rows.length !== wanted.length || rows.length < 2)
            return yield* new DictionaryChanged()
          const [first, ...others] = rows
          const together = yield* written(
            draft.columns,
            cells ??
              mergedCells(
                draft.columns,
                rows.map((row) => row.cells),
              ),
          )
          yield* removeRows(
            as.tenantId,
            draft,
            others.map(({ key }) => key),
          )
          yield* writeRows(
            as.tenantId,
            draft,
            [
              {
                key: first!.key,
                position: first!.position,
                revision: first!.revision + 1,
                cells: together,
              },
            ],
            who,
          )
          return { key: first!.key }
        }),
      ),
    ),
  }
}
