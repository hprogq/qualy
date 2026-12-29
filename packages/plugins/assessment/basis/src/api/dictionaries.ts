import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { CELL_MOST, COLUMNS_MOST, KINDS, OPTIONS_MOST, ROLES } from '../dictionaries/columns.ts'
import {
  CharterNotFound,
  DictionaryChanged,
  DictionaryImportRefused,
  DictionaryNotFound,
  DictionaryRefused,
} from '../errors.ts'

// The dictionaries over the wire: their list, one with its columns, rows and
// editions, a file brought into one, and the questions looked up in them.

const unit = Schema.Struct({ id: Schema.String, name: Schema.String })
const nullable = Schema.NullOr(Schema.String)
const kind = Schema.Literals([...KINDS])
const role = Schema.NullOr(Schema.Literals([...ROLES]))

const column = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  kind,
  /** whether it says what a row is called, or what else it is called */
  role,
  options: Schema.optional(Schema.Array(Schema.String)),
})
export const columns = Schema.Array(column)
/** what a row says, by the keys of the columns; nothing for an empty cell */
export const cells = Schema.Record(Schema.String, Schema.String)

const line = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  unit,
  columns: Schema.Array(Schema.String),
  rows: Schema.Number,
  /** names that stand on more than one row */
  repeated: Schema.Number,
  /** how much of it is changed and not published */
  changes: Schema.Number,
  published: Schema.Boolean,
  withdrawn: Schema.Boolean,
  offered: Schema.Boolean,
  uses: Schema.Number,
  updatedAt: Schema.String,
})

const edition = Schema.Struct({
  id: Schema.String,
  number: Schema.Number,
  state: Schema.Literals(['draft', 'published', 'replaced']),
  name: Schema.String,
  columns,
  rows: Schema.Number,
  repeated: Schema.Number,
  changes: Schema.Number,
  /** what the files were called that were brought into it, in their order */
  files: Schema.Array(Schema.String),
  /** handed back with a change of the columns */
  revision: Schema.Number,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  publishedAt: nullable,
  publishedBy: nullable,
})

const detail = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  unit,
  /** whether the reader keeps it, or it only comes to them */
  keeps: Schema.Boolean,
  withdrawn: Schema.Boolean,
  updatedAt: Schema.String,
  updatedBy: nullable,
  current: Schema.NullOr(edition),
  /** what is being changed, for its keepers; with no `changes` in it there is nothing to publish */
  draft: Schema.NullOr(edition),
  /** every edition that was published, the newest first */
  editions: Schema.Array(edition),
  uses: Schema.Number,
  shares: Schema.Number,
})

const row = Schema.Struct({
  key: Schema.String,
  /** which row of all of them it is, from 1 */
  number: Schema.Number,
  /** handed back with a change of the row */
  revision: Schema.Number,
  cells,
  /** the columns whose cell is not what the column is for */
  odd: Schema.Array(Schema.String),
  /** what is different of it from what is in force */
  change: Schema.NullOr(Schema.Literals(['added', 'changed'])),
})

/** what the dictionary comes to after a change */
const after = {
  editionId: Schema.String,
  rows: Schema.Number,
  repeated: Schema.Number,
  changes: Schema.Number,
}

const key = boundedText(16).check(Schema.isMinLength(1))
const cellsInput = Schema.Record(key, boundedText(CELL_MOST))
const columnName = trimmedName(63)
const options = Schema.optional(
  Schema.Array(boundedText(100)).check(Schema.isMaxLength(OPTIONS_MOST)),
)

const mapping = Schema.Struct({
  /** which column of the file, from 0 */
  at: Schema.Int,
  /** the column it goes into; null for one that is new or left out */
  to: Schema.NullOr(key),
  /** what a new one is to be; missing for one that is left out */
  as: Schema.optional(Schema.Struct({ name: columnName, kind, role, options })),
})

/** how a file is to be read; whatever is left out is proposed */
const reading = Schema.Struct({
  /** which of its tables, from 0 */
  table: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  /** which row says what the columns are, from 0; null where none does */
  head: Schema.optional(Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)))),
  mappings: Schema.optional(Schema.Array(mapping).check(Schema.isMaxLength(COLUMNS_MOST))),
  /** what becomes of a row whose name is there already */
  existing: Schema.optional(Schema.Literals(['update', 'keep'])),
})

const preview = Schema.Struct({
  importId: Schema.String,
  fileName: Schema.String,
  tables: Schema.Array(Schema.Struct({ name: Schema.String, rows: Schema.Number })),
  table: Schema.Number,
  head: Schema.NullOr(Schema.Number),
  /** what the first rows say, one of which may name the columns */
  heads: Schema.Array(Schema.Array(Schema.String)),
  existing: Schema.Literals(['update', 'keep']),
  columns: Schema.Array(
    Schema.Struct({
      at: Schema.Number,
      to: nullable,
      as: Schema.optional(
        Schema.Struct({
          name: Schema.String,
          kind,
          role,
          options: Schema.optional(Schema.Array(Schema.String)),
        }),
      ),
      /** what the file calls it; empty where it does not */
      name: Schema.String,
      /** a few of the things that stand in it */
      seen: Schema.Array(Schema.String),
      kind,
    }),
  ),
  counts: Schema.Struct({
    rows: Schema.Number,
    fresh: Schema.Number,
    changed: Schema.Number,
    same: Schema.Number,
    repeated: Schema.Number,
    /** rows without a name, which are left out */
    nameless: Schema.Number,
  }),
})

const offer = Schema.Struct({ units: Schema.Array(unit), token: Schema.String })

const bound = Schema.Struct({
  id: Schema.String,
  editionId: Schema.String,
  /** the edition the round refers to */
  number: Schema.Number,
  name: Schema.String,
  unit: Schema.String,
  rows: Schema.Number,
  withdrawn: Schema.Boolean,
  /** what the edition in force has otherwise, where nobody has decided about it yet */
  later: Schema.NullOr(
    Schema.Struct({
      number: Schema.Number,
      added: Schema.Number,
      removed: Schema.Number,
      changed: Schema.Number,
      columns: Schema.Number,
    }),
  ),
})
const boundList = Schema.Struct({
  dictionaries: Schema.Array(bound),
  /** which list this is, handed back with the next one; null for one with nothing on it */
  token: nullable,
})

export const lookup = Schema.Struct({
  dictionaries: Schema.Array(
    Schema.Struct({ id: Schema.String, name: Schema.String, rows: Schema.Number, columns }),
  ),
  /** of all of them together, the nearest first */
  rows: Schema.Array(
    Schema.Struct({
      dictionaryId: Schema.String,
      key: Schema.String,
      cells,
      odd: Schema.Array(Schema.String),
      /** how near it is, from 0 to 1 */
      near: Schema.Number,
      why: Schema.Struct({
        /** which of the words that were asked about */
        word: Schema.String,
        /** the name or other name it was held against, and its column */
        name: Schema.String,
        column: Schema.String,
        how: Schema.Literals(['same', 'inside', 'part', 'short', 'letters']),
      }),
    }),
  ),
})

const of = { params: Schema.Struct({ dictionaryId: uuidInput }) }
const round = { params: Schema.Struct({ batchId: uuidInput }) }
const question = { params: Schema.Struct({ batchId: uuidInput, itemId: uuidInput }) }
const refusals = [DictionaryNotFound, AccessDenied] as const
const root = '/assessment/dictionaries'

export const dictionaryEndpoints = [
  /** how many there are, by the unit that keeps them */
  HttpApiEndpoint.get('dictionaryOverview', `${root}/overview`, {
    success: Schema.Struct({
      all: Schema.Number,
      units: Schema.Array(Schema.Struct({ ...unit.fields, many: Schema.Number })),
      /** what only comes to the reader because another unit offers it */
      offered: Schema.Number,
      /** how many of those they keep have repeated names, or something nobody published */
      waiting: Schema.Struct({ repeated: Schema.Number, unpublished: Schema.Number }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listDictionaries', root, {
    query: Schema.Struct({
      ...numberedPageQuery,
      unit: Schema.optional(uuidInput),
      offered: Schema.optional(Schema.Literal('true')),
      search: Schema.optional(boundedText(200)),
    }),
    success: numberedPageOf(line),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createDictionary', root, {
    payload: Schema.Struct({
      orgNodeId: uuidInput,
      name: trimmedName(255),
      /** what the column with the names is to be called */
      nameColumn: columnName,
    }),
    success: Schema.Struct({ dictionaryId: Schema.String }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // the table that stands in a clause of a charter, as a dictionary of the same unit
  HttpApiEndpoint.post(
    'createDictionaryFromClause',
    '/assessment/charters/:charterId/clauses/:clauseId/dictionaries',
    {
      params: Schema.Struct({ charterId: uuidInput, clauseId: uuidInput }),
      payload: Schema.Struct({ name: trimmedName(255) }),
      success: Schema.Struct({ dictionaryId: Schema.String }),
      error: [CharterNotFound, AccessDenied, DictionaryRefused, BadRequest],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.get('getDictionary', `${root}/:dictionaryId`, {
    ...of,
    success: detail,
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('renameDictionary', `${root}/:dictionaryId/name`, {
    ...of,
    payload: Schema.Struct({ name: trimmedName(255) }),
    error: refusals,
  }).middleware(Authenticated),
  // the columns as they are to be, in their order
  HttpApiEndpoint.put('putDictionaryColumns', `${root}/:dictionaryId/columns`, {
    ...of,
    payload: Schema.Struct({
      revision: Schema.Int,
      columns: Schema.Array(
        Schema.Struct({ key: Schema.optional(key), name: columnName, kind, role, options }),
      ).check(Schema.isMinLength(1), Schema.isMaxLength(COLUMNS_MOST)),
    }),
    success: Schema.Struct({ ...after, columns, revision: Schema.Number }),
    error: [...refusals, DictionaryChanged, DictionaryRefused, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listDictionaryRows', `${root}/:dictionaryId/rows`, {
    ...of,
    query: Schema.Struct({
      ...numberedPageQuery,
      /** missing for the one the reader works with: what is being changed, or what is in force */
      edition: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(200)),
    }),
    success: Schema.Struct({ ...numberedPageOf(row).fields, columns }),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  // one row, or as many as somebody pasted
  HttpApiEndpoint.post('addDictionaryRows', `${root}/:dictionaryId/rows`, {
    ...of,
    payload: Schema.Struct({
      rows: Schema.Array(cellsInput).check(Schema.isMinLength(1), Schema.isMaxLength(2_000)),
    }),
    success: Schema.Struct({ ...after, keys: Schema.Array(Schema.String) }),
    error: [...refusals, DictionaryRefused, BadRequest],
  }).middleware(Authenticated),
  // the cells that are named and no others; one with nothing in it is emptied
  HttpApiEndpoint.put('changeDictionaryRow', `${root}/:dictionaryId/rows/:key`, {
    params: Schema.Struct({ dictionaryId: uuidInput, key: uuidInput }),
    payload: Schema.Struct({ revision: Schema.Int, cells: cellsInput }),
    success: Schema.Struct({ ...after, revision: Schema.Number }),
    error: [...refusals, DictionaryChanged, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('removeDictionaryRows', `${root}/:dictionaryId/rows/removals`, {
    ...of,
    payload: Schema.Struct({
      keys: Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(2_000)),
    }),
    success: Schema.Struct(after),
    error: refusals,
  }).middleware(Authenticated),
  // several rows as one, in the place of the first of them; what it is to say where they differ
  HttpApiEndpoint.post('mergeDictionaryRows', `${root}/:dictionaryId/rows/mergers`, {
    ...of,
    payload: Schema.Struct({
      keys: Schema.Array(uuidInput).check(Schema.isMinLength(2), Schema.isMaxLength(100)),
      cells: Schema.optional(cellsInput),
    }),
    success: Schema.Struct({ ...after, key: Schema.String }),
    error: [...refusals, DictionaryChanged, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listRepeatedNames', `${root}/:dictionaryId/repeated`, {
    ...of,
    query: Schema.Struct(numberedPageQuery),
    success: Schema.Struct({
      ...numberedPageOf(
        Schema.Struct({
          name: Schema.String,
          /** whether its rows say the same */
          same: Schema.Boolean,
          rows: Schema.Array(row),
        }),
      ).fields,
      columns,
    }),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  // permission to put one file in; the grant is the store's own
  HttpApiEndpoint.post('prepareDictionaryUpload', `${root}/:dictionaryId/uploads`, {
    ...of,
    payload: Schema.Struct({
      fileName: trimmedName(255),
      declaredMime: boundedText(127),
      size: Schema.String.check(Schema.isPattern(/^[1-9]\d{0,11}$/)),
    }),
    success: Schema.Struct({
      reservationId: Schema.String,
      attachmentId: Schema.String,
      grant: Schema.Struct({ driver: Schema.String, payload: Schema.Json }),
      expiresAt: Schema.String,
    }),
    error: [...refusals, DictionaryImportRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('openDictionaryImport', `${root}/:dictionaryId/imports`, {
    ...of,
    payload: Schema.Struct({ reservationId: uuidInput }),
    success: preview,
    error: [...refusals, DictionaryImportRefused],
  }).middleware(Authenticated),
  // the same file read as it is asked for; it writes nothing
  HttpApiEndpoint.post(
    'previewDictionaryImport',
    `${root}/:dictionaryId/imports/:importId/previews`,
    {
      params: Schema.Struct({ dictionaryId: uuidInput, importId: uuidInput }),
      payload: reading,
      success: preview,
      error: [...refusals, DictionaryImportRefused],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post(
    'applyDictionaryImport',
    `${root}/:dictionaryId/imports/:importId/applications`,
    {
      params: Schema.Struct({ dictionaryId: uuidInput, importId: uuidInput }),
      payload: reading,
      success: Schema.Struct({
        fresh: Schema.Number,
        changed: Schema.Number,
        repeated: Schema.Number,
      }),
      error: [...refusals, DictionaryImportRefused, DictionaryRefused],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post('publishDictionary', `${root}/:dictionaryId/publications`, {
    ...of,
    success: Schema.Struct({ number: Schema.Number }),
    error: [...refusals, DictionaryRefused],
  }).middleware(Authenticated),
  // nothing of what was changed is kept; one that was never published goes with it
  HttpApiEndpoint.delete('discardDictionaryDraft', `${root}/:dictionaryId/draft`, {
    ...of,
    error: [...refusals, DictionaryRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('withdrawDictionary', `${root}/:dictionaryId/withdrawn`, {
    ...of,
    payload: Schema.Struct({ withdrawn: Schema.Boolean }),
    error: [...refusals, DictionaryRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('compareDictionaryEditions', `${root}/:dictionaryId/comparison`, {
    ...of,
    query: Schema.Struct({ ...numberedPageQuery, from: uuidInput, to: uuidInput }),
    success: Schema.Struct({
      ...numberedPageOf(
        Schema.Struct({
          key: Schema.String,
          was: Schema.NullOr(cells),
          now: Schema.NullOr(cells),
        }),
      ).fields,
      from: columns,
      to: columns,
      added: Schema.Number,
      removed: Schema.Number,
      changed: Schema.Number,
    }),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listDictionaryUses', `${root}/:dictionaryId/uses`, {
    ...of,
    success: Schema.Struct({
      uses: Schema.Array(
        Schema.Struct({
          batchId: Schema.String,
          batchName: Schema.String,
          itemId: Schema.String,
          itemTitle: Schema.String,
          /** the edition it refers to */
          number: Schema.Number,
        }),
      ),
    }),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getDictionarySharing', `${root}/:dictionaryId/sharing`, {
    ...of,
    success: offer,
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putDictionarySharing', `${root}/:dictionaryId/sharing`, {
    ...of,
    payload: Schema.Struct({
      token: Schema.String,
      unitIds: Schema.Array(uuidInput).check(Schema.isMaxLength(200)),
    }),
    success: offer,
    error: [...refusals, DictionaryChanged, BadRequest],
  }).middleware(Authenticated),

  // ---- the questions of a round, for whoever runs it ----
  /** the dictionaries a round may refer to */
  HttpApiEndpoint.get('listRoundDictionaries', '/assessment/batches/:batchId/dictionaries', {
    ...round,
    success: Schema.Struct({
      dictionaries: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          unit: Schema.String,
          rows: Schema.Number,
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'listQuestionDictionaries',
    '/assessment/batches/:batchId/item-dictionaries',
    {
      ...round,
      success: Schema.Struct({
        /** only the questions that refer to any */
        questions: Schema.Array(Schema.Struct({ itemId: Schema.String, ...boundList.fields })),
      }),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.put(
    'putQuestionDictionaries',
    '/assessment/batches/:batchId/items/:itemId/dictionaries',
    {
      ...question,
      payload: Schema.Struct({
        token: nullable,
        dictionaryIds: Schema.Array(uuidInput).check(Schema.isMaxLength(10)),
      }),
      success: boundList,
      error: [BatchNotFound, ItemNotFound, AccessDenied, DictionaryChanged, BadRequest],
    },
  ).middleware(Authenticated),
  // of those with a later edition: follow it, or keep to the one there is
  HttpApiEndpoint.post(
    'followDictionaryEdition',
    '/assessment/batches/:batchId/items/:itemId/dictionaries/updates',
    {
      ...question,
      payload: Schema.Struct({ follow: Schema.Array(uuidInput), keep: Schema.Array(uuidInput) }),
      success: boundList,
      error: [BatchNotFound, ItemNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  // what somebody who wrote this would find; a hint, and nothing is counted by it
  HttpApiEndpoint.get(
    'findDictionaryRows',
    '/assessment/batches/:batchId/items/:itemId/dictionary-rows',
    {
      ...question,
      query: Schema.Struct({ q: boundedText(600) }),
      success: lookup,
      error: [BatchNotFound, ItemNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
] as const
