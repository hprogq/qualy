import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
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
import { CELL_MOST, COLUMNS_MOST, KINDS, OPTIONS_MOST } from '../dictionaries/columns.ts'
import {
  CharterNotFound,
  DictionaryChanged,
  DictionaryImportRefused,
  DictionaryNotFound,
  DictionaryRefused,
} from '../errors.ts'
import { DICTIONARIES_MOST } from '../question/words.ts'
import { usesOf } from './uses.ts'

// The dictionaries over the wire: their list, one with its columns, rows and
// editions, a file brought into one, and the questions looked up in them.

const unit = Schema.Struct({ id: Schema.String, name: Schema.String })
const nullable = Schema.NullOr(Schema.String)
const kind = Schema.Literals([...KINDS])

const column = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  kind,
  /** it is one of those that tell a row from every other */
  prime: Schema.Boolean,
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
  /** what the first of its rows are called, or the first with what is looked for */
  few: Schema.Array(Schema.String),
  rows: Schema.Number,
  withdrawn: Schema.Boolean,
  /** something of it is changed and not published */
  revising: Schema.Boolean,
  uses: Schema.Number,
  publishedAt: Schema.String,
})

/** one nobody has published yet, or a file that is read to become one */
const pendingLine = Schema.Struct({
  /** of the dictionary, or of the file for as long as that is read */
  id: Schema.String,
  /** how far its file has got, where there is no dictionary yet */
  reading: Schema.NullOr(
    Schema.Struct({
      state: Schema.Literals(['waiting', 'reading', 'unreadable']),
      reason: nullable,
      pagesRead: Schema.Number,
      pagesTotal: Schema.NullOr(Schema.Number),
    }),
  ),
  name: Schema.String,
  unit,
  rows: Schema.Number,
  /** what stands on more than one row, by the columns that should tell them apart */
  repeated: Schema.Number,
  broughtAt: Schema.String,
})

/** the newest first, unless they are asked for the other way round */
const order = Schema.optional(Schema.Literals(['newest', 'oldest']))

const edition = Schema.Struct({
  id: Schema.String,
  number: Schema.Number,
  state: Schema.Literals(['draft', 'published', 'replaced']),
  name: Schema.String,
  /** what whoever published it calls it; null where nobody said */
  label: nullable,
  columns,
  rows: Schema.Number,
  repeated: Schema.Number,
  changes: Schema.Number,
  /** the files that were brought into it, in their order */
  files: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      /** the file itself, for whoever may have it */
      file: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          size: Schema.Number,
          /** it has pages that can be looked at beside the rows */
          paged: Schema.Boolean,
          /** its pages were pictures, and models read them */
          read: Schema.Boolean,
        }),
      ),
    }),
  ),
  /** one more every time anything of it is saved */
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

/** a row as it was written: nothing is made of a cell on its way */
const sheetRow = Schema.Struct({
  key: Schema.String,
  position: Schema.Number,
  cells,
  /** what a file has otherwise, which somebody still has to decide about */
  offered: Schema.optionalKey(cells),
  /** what it says in the edition in force, where that is not the same; null where it is not in it */
  was: Schema.optionalKey(Schema.NullOr(cells)),
})

/** what the list comes to once it is saved, and what the next saving of it goes by */
const saved = {
  editionId: Schema.String,
  revision: Schema.Number,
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
/** as many rows as are saved with one request; a longer list goes in several */
export const SAVED_AT_ONCE = 2_000

/** which tables of an opened file, by their numbers from 0 */
const tableNumbers = Schema.Array(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(500),
)

/** what a file has in it, for whoever chooses among its tables */
const openedImport = Schema.Struct({
  importId: Schema.String,
  fileName: Schema.String,
  tables: Schema.Array(
    Schema.Struct({
      /** what stands over it; empty where nothing does */
      name: Schema.String,
      /** the first and the last page it stands on, where the file has pages */
      pages: Schema.NullOr(Schema.Tuple([Schema.Number, Schema.Number])),
      rows: Schema.Number,
      columns: Schema.Array(Schema.String),
      chosen: Schema.Boolean,
    }),
  ),
  /** whether they are one list, parted by what stands over each */
  together: Schema.Boolean,
  /** its pages are pictures: what is in it is known once they were read, which goes on by itself */
  scanned: Schema.Boolean,
  /** how many of its pages are pictures nobody here can read */
  unread: Schema.Number,
})

const offer = Schema.Struct({ units: Schema.Array(unit), token: Schema.String })

const bound = Schema.Struct({
  id: Schema.String,
  editionId: Schema.String,
  /** the edition the question goes by, and what that is called */
  number: Schema.Number,
  label: nullable,
  publishedAt: nullable,
  name: Schema.String,
  unit: Schema.String,
  rows: Schema.Number,
  withdrawn: Schema.Boolean,
  /** what the edition in force has otherwise, where nobody has decided about it yet */
  later: Schema.NullOr(
    Schema.Struct({
      editionId: Schema.String,
      number: Schema.Number,
      label: nullable,
      publishedAt: nullable,
      added: Schema.Number,
      removed: Schema.Number,
      changed: Schema.Number,
      columns: Schema.Number,
    }),
  ),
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

/** a page of its rows as whoever only reads them has them */
export const readRows = Schema.Struct({
  ...numberedPageOf(Schema.Struct({ key: Schema.String, number: Schema.Number, cells })).fields,
  columns,
})

/** a page of what is otherwise in one edition than in an earlier one */
const compared = Schema.Struct({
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
})

const of = { params: Schema.Struct({ dictionaryId: uuidInput }) }
/** some editions in an address, each after the dictionary it is of; one without is what is in force */
const editionIds = Schema.String.check(
  Schema.isPattern(/^[0-9a-f-]{36}(?::[0-9a-f-]{36})?(?:,[0-9a-f-]{36}(?::[0-9a-f-]{36})?)*$/),
  Schema.isMaxLength(DICTIONARIES_MOST * 74),
)
const round = { params: Schema.Struct({ batchId: uuidInput }) }
const question = { params: Schema.Struct({ batchId: uuidInput, itemId: uuidInput }) }
const refusals = [DictionaryNotFound, AccessDenied] as const
const root = '/assessment/dictionaries'
const imports = '/assessment/dictionary-imports'
/** a count in an address */
const wholeNumber = Schema.String.check(Schema.isPattern(/^\d{1,6}$/))

export const dictionaryEndpoints = [
  /** how many there are, by the unit that keeps them */
  HttpApiEndpoint.get('dictionaryOverview', `${root}/overview`, {
    success: Schema.Struct({
      all: Schema.Number,
      /** as they stand under each other */
      units: Schema.Array(
        Schema.Struct({ ...unit.fields, depth: Schema.Number, many: Schema.Number }),
      ),
      /** what only comes to the reader because another unit offers it */
      offered: Schema.Number,
      /** what nobody has published yet, and how much of it waits for somebody */
      pending: Schema.Struct({ all: Schema.Number, due: Schema.Number }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listDictionaries', root, {
    query: Schema.Struct({
      ...numberedPageQuery,
      unit: Schema.optional(uuidInput),
      offered: Schema.optional(Schema.Literal('true')),
      search: Schema.optional(boundedText(200)),
      order,
    }),
    success: numberedPageOf(line),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPendingDictionaries', `${root}/pending`, {
    query: Schema.Struct({
      ...numberedPageQuery,
      search: Schema.optional(boundedText(200)),
      order,
    }),
    success: numberedPageOf(pendingLine),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createDictionary', root, {
    payload: Schema.Struct({
      orgNodeId: uuidInput,
      name: trimmedName(255),
      /** what its first columns are called, the first of which tells its rows apart */
      columns: Schema.Array(columnName).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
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
  // the whole list in parts, each of as many rows as are read at once
  HttpApiEndpoint.get('getDictionarySheet', `${root}/:dictionaryId/sheet`, {
    ...of,
    query: Schema.Struct({
      /** missing for the one the reader works with: what is being changed, or what is in force */
      edition: Schema.optional(uuidInput),
      /** the row it begins with, from 0 */
      from: Schema.optional(wholeNumber),
    }),
    success: Schema.Struct({
      edition: Schema.Struct({
        id: Schema.String,
        number: Schema.Number,
        state: Schema.Literals(['draft', 'published', 'replaced']),
        revision: Schema.Number,
      }),
      columns,
      total: Schema.Number,
      /** how many rows of the edition in force are not in it any more */
      removed: Schema.Number,
      from: Schema.Number,
      rows: Schema.Array(sheetRow),
    }),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  // what stands on the pages of a file somebody brought into it, to hold its rows against
  HttpApiEndpoint.get('getDictionarySource', `${root}/:dictionaryId/sources/:attachmentId`, {
    params: Schema.Struct({ dictionaryId: uuidInput, attachmentId: uuidInput }),
    success: Schema.Struct({
      fileName: Schema.String,
      pages: Schema.Array(
        Schema.Struct({
          number: Schema.Number,
          width: Schema.NullOr(Schema.Number),
          height: Schema.NullOr(Schema.Number),
          lines: Schema.Array(
            Schema.Struct({
              text: Schema.String,
              /** in thousandths of the page: left, top, right and bottom */
              place: Schema.NullOr(
                Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
              ),
              cells: Schema.optionalKey(Schema.Array(Schema.String)),
            }),
          ),
          /** what it looks like, as a file; null until it was drawn */
          pictureId: nullable,
        }),
      ),
    }),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  // an edition as a workbook of one sheet: the one the reader works with, or the one that is named
  HttpApiEndpoint.get('exportDictionary', `${root}/:dictionaryId/workbook`, {
    ...of,
    query: Schema.Struct({ edition: Schema.optional(uuidInput) }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  // what somebody changed on their page: rows as they are to be, and those that are to go
  HttpApiEndpoint.put('putDictionarySheet', `${root}/:dictionaryId/sheet`, {
    ...of,
    payload: Schema.Struct({
      /** the edition the page was read from, and how often it had been saved by then */
      editionId: uuidInput,
      revision: Schema.Int,
      /** missing where none was touched */
      columns: Schema.optional(
        Schema.Array(
          Schema.Struct({ key, name: columnName, kind, prime: Schema.Boolean, options }),
        ).check(Schema.isMinLength(1), Schema.isMaxLength(COLUMNS_MOST)),
      ),
      rows: Schema.Array(
        Schema.Struct({
          key: uuidInput,
          position: Schema.Finite,
          cells: cellsInput,
          offered: Schema.optional(cellsInput),
        }),
      ).check(Schema.isMaxLength(SAVED_AT_ONCE)),
      removed: Schema.Array(uuidInput).check(Schema.isMaxLength(20_000)),
      /** the files something on the page was taken from */
      imports: Schema.Array(uuidInput).check(Schema.isMaxLength(50)),
    }),
    success: Schema.Struct(saved),
    error: [...refusals, DictionaryChanged, DictionaryRefused, BadRequest],
  }).middleware(Authenticated),
  // the same list again under another name, published by nobody
  HttpApiEndpoint.post('copyDictionary', `${root}/:dictionaryId/copies`, {
    ...of,
    payload: Schema.Struct({ orgNodeId: uuidInput, name: trimmedName(255), editionId: uuidInput }),
    success: Schema.Struct({ ...saved, dictionaryId: Schema.String }),
    error: refusals,
  }).middleware(Authenticated),
  // permission to put one file in; the grant is the store's own
  HttpApiEndpoint.post('prepareDictionaryUpload', '/assessment/dictionary-uploads', {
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
    error: [AccessDenied, DictionaryImportRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('openDictionaryImport', imports, {
    payload: Schema.Struct({ reservationId: uuidInput }),
    success: openedImport,
    error: [AccessDenied, DictionaryImportRefused],
  }).middleware(Authenticated),
  // what some tables of an opened file come to as one list, in parts as a dictionary is read
  HttpApiEndpoint.get('listDictionaryImportRows', `${imports}/:importId/rows`, {
    params: Schema.Struct({ importId: uuidInput }),
    query: Schema.Struct({
      /** which of its tables, by their numbers from 0 with a comma between them */
      tables: Schema.String.check(Schema.isPattern(/^\d{1,3}(,\d{1,3}){0,199}$/)),
      from: Schema.optional(wholeNumber),
    }),
    success: Schema.Struct({
      columns: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          kind,
          options: Schema.optional(Schema.Array(Schema.String)),
        }),
      ),
      total: Schema.Number,
      from: Schema.Number,
      rows: Schema.Array(Schema.Array(Schema.String)),
    }),
    error: [DictionaryImportRefused],
  }).middleware(Authenticated),
  // one dictionary of everything that was chosen, or one of each table
  HttpApiEndpoint.post('createDictionariesFromFiles', `${imports}/dictionaries`, {
    payload: Schema.Struct({
      orgNodeId: uuidInput,
      files: Schema.Array(
        Schema.Struct({
          importId: uuidInput,
          /** none for one whose pages are read first */
          tables: Schema.Union([tableNumbers, Schema.Tuple([])]),
        }),
      ).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
      together: Schema.Boolean,
    }),
    success: Schema.Struct({
      dictionaryIds: Schema.Array(Schema.String),
      /** how many of the files are read first, and become dictionaries after that */
      reading: Schema.Number,
    }),
    error: [AccessDenied, DictionaryImportRefused, DictionaryRefused],
  }).middleware(Authenticated),
  // one that could not be read, once more or not at all
  HttpApiEndpoint.post('readDictionaryImportAgain', `${imports}/:importId/readings`, {
    params: Schema.Struct({ importId: uuidInput }),
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('dropDictionaryImport', `${imports}/:importId`, {
    params: Schema.Struct({ importId: uuidInput }),
    error: refusals,
  }).middleware(Authenticated),
  HttpApiEndpoint.post('publishDictionary', `${root}/:dictionaryId/publications`, {
    ...of,
    payload: Schema.Struct({
      /** what this edition is called */
      label: trimmedName(100),
      editionId: uuidInput,
      revision: Schema.Int,
    }),
    success: Schema.Struct({ number: Schema.Number }),
    error: [...refusals, DictionaryRefused, DictionaryChanged],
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
    success: compared,
    error: [DictionaryNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listDictionaryUses', `${root}/:dictionaryId/uses`, {
    ...of,
    success: usesOf({}),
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
  // one of them as it stands, for whoever is about to have a question looked up in it
  HttpApiEndpoint.get(
    'listRoundDictionaryRows',
    '/assessment/batches/:batchId/dictionaries/:dictionaryId/rows',
    {
      params: Schema.Struct({ batchId: uuidInput, dictionaryId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        /** the edition in force where it is missing */
        edition: Schema.optional(uuidInput),
        search: Schema.optional(boundedText(200)),
      }),
      success: readRows,
      error: [BatchNotFound, AccessDenied, DictionaryNotFound],
    },
  ).middleware(Authenticated),
  // what the edition in force of one of them has otherwise than the one a question goes by
  HttpApiEndpoint.get(
    'listRoundDictionaryChanges',
    '/assessment/batches/:batchId/dictionaries/:dictionaryId/changes',
    {
      params: Schema.Struct({ batchId: uuidInput, dictionaryId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        from: uuidInput,
        how: Schema.optional(Schema.Literals(['added', 'removed', 'changed'])),
      }),
      success: compared,
      error: [BatchNotFound, AccessDenied, DictionaryNotFound],
    },
  ).middleware(Authenticated),
  /** some of them as a question that is looked up in them has them, whether or not one is */
  HttpApiEndpoint.get('describeDictionaries', '/assessment/batches/:batchId/dictionaries/named', {
    ...round,
    query: Schema.Struct({ ids: editionIds }),
    success: Schema.Struct({ dictionaries: Schema.Array(bound) }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'listQuestionDictionaries',
    '/assessment/batches/:batchId/item-dictionaries',
    {
      ...round,
      success: Schema.Struct({
        /** only the questions that refer to any */
        questions: Schema.Array(
          Schema.Struct({ itemId: Schema.String, dictionaries: Schema.Array(bound) }),
        ),
      }),
      error: [BatchNotFound, AccessDenied],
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
