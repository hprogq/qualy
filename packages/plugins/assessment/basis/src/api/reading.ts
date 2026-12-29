import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { ItemNotFound, ReviewNotFound } from '@qualy/plugin-assessment/errors'
import { CharterNotFound, DictionaryNotFound } from '../errors.ts'
import { calledView } from './charters.ts'
import { cells, columns, lookup } from './dictionaries.ts'
import { pointList } from './points.ts'

// What a question is judged by, for those who read it: the clauses it goes by
// and the lists names are looked up in for whoever files, and all of it for
// whoever judges.

const clause = Schema.Struct({
  id: Schema.String,
  /** the same clause in every edition it is in */
  key: Schema.String,
  ...calledView,
  /** a paragraph to a line, and tables with strokes between their cells */
  body: Schema.String,
  charterId: Schema.String,
  charter: Schema.String,
  code: Schema.NullOr(Schema.String),
  /** the reader may look at the file it stands in */
  opens: Schema.Boolean,
})

const thousandths = Schema.Number
const list = Schema.Struct({ id: Schema.String, name: Schema.String, rows: Schema.Number })
/** what the lists have for some words; a hint, and nothing is counted by it */
const looked = Schema.Struct({
  q: boundedText(600),
  /** one of them alone; all of the question's where it is missing */
  dictionary: Schema.optional(uuidInput),
})
const question = { params: Schema.Struct({ itemId: uuidInput }) }
const claim = { params: Schema.Struct({ instanceId: uuidInput }) }
const ofQuestion = '/assessment/items/:itemId/judged-by'
const ofClause = '/assessment/items/:itemId/charter-clauses/:clauseId/original'
const ofClaim = '/assessment/review/instances/:instanceId/judged-by'

export const readingEndpoints = [
  HttpApiEndpoint.get('getQuestionBasis', ofQuestion, {
    ...question,
    success: Schema.Struct({ clauses: Schema.Array(clause), dictionaries: Schema.Array(list) }),
    error: [ItemNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('lookUpForQuestion', `${ofQuestion}/dictionary-rows`, {
    ...question,
    query: looked,
    success: lookup,
    error: [ItemNotFound, BadRequest],
  }).middleware(Authenticated),
  // the file a clause stands in, as pages to look at or as the words it is
  HttpApiEndpoint.get('getClauseOriginal', ofClause, {
    params: Schema.Struct({ itemId: uuidInput, clauseId: uuidInput }),
    success: Schema.Struct({
      charter: Schema.String,
      fileName: Schema.String,
      pages: Schema.Array(
        Schema.Struct({
          number: Schema.Number,
          width: Schema.NullOr(Schema.Number),
          height: Schema.NullOr(Schema.Number),
          /** where the clause stands on it */
          at: Schema.NullOr(Schema.Tuple([thousandths, thousandths, thousandths, thousandths])),
        }),
      ),
      lines: Schema.Array(
        Schema.Struct({
          text: Schema.String,
          level: Schema.optional(Schema.Number),
          cells: Schema.optional(Schema.Array(Schema.String)),
          /** it is of the clause */
          own: Schema.Boolean,
        }),
      ),
    }),
    error: [ItemNotFound, CharterNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getClausePicture', `${ofClause}/pages/:number`, {
    params: Schema.Struct({
      itemId: uuidInput,
      clauseId: uuidInput,
      number: Schema.String.check(Schema.isPattern(/^[1-9]\d{0,3}$/)),
    }),
    query: Schema.Struct({ side: Schema.optional(Schema.Literals(['1200', '2400'])) }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [ItemNotFound, CharterNotFound],
  }).middleware(Authenticated),

  // ---- a claim, for whoever judges it ----
  HttpApiEndpoint.get('getClaimBasis', ofClaim, {
    ...claim,
    success: Schema.Struct({
      batchId: Schema.String,
      itemId: Schema.String,
      points: Schema.Struct({ question: pointList, round: pointList }),
      clauses: Schema.Array(clause),
      dictionaries: Schema.Array(list),
      /** the reader runs the round, and may change the points of the question */
      manages: Schema.Boolean,
      /** and may have a model draft some */
      assisted: Schema.Boolean,
    }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('lookUpForClaim', `${ofClaim}/dictionary-rows`, {
    ...claim,
    query: looked,
    success: lookup,
    error: [ReviewNotFound, BadRequest],
  }).middleware(Authenticated),
  // a list itself, for whoever has to see that something is not in it
  HttpApiEndpoint.get('listRowsForClaim', `${ofClaim}/dictionaries/:dictionaryId/rows`, {
    params: Schema.Struct({ instanceId: uuidInput, dictionaryId: uuidInput }),
    query: Schema.Struct({
      ...numberedPageQuery,
      search: Schema.optional(boundedText(200)),
    }),
    success: Schema.Struct({
      ...numberedPageOf(Schema.Struct({ key: Schema.String, number: Schema.Number, cells })).fields,
      columns,
    }),
    error: [ReviewNotFound, DictionaryNotFound],
  }).middleware(Authenticated),
] as const
