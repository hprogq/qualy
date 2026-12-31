import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { BadRequest, boundedText, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { candidateItem } from '@qualy/plugin-assessment/api/candidate'
import { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterNotFound, NoModel } from '../errors.ts'
import { CLAUSES_MOST, POINT_LENGTH_MOST, POINTS_MOST } from '../question/words.ts'
import { calledView, clauseView } from './charters.ts'
import { original } from './reading.ts'

// The clauses the questions of a round are judged by, for whoever runs it.

const said = {
  id: Schema.String,
  /** the same clause in every edition it is in */
  key: Schema.String,
  ...calledView,
  body: Schema.String,
}
/** what an edition is called: by what whoever published it said, or by its number */
const named = { number: Schema.Number, label: Schema.NullOr(Schema.String) }
const publishedAt = Schema.NullOr(Schema.String)
const boundClause = Schema.Struct({
  ...said,
  charterId: Schema.String,
  editionId: Schema.String,
  charter: Schema.String,
  code: Schema.NullOr(Schema.String),
  /** the edition the question goes by */
  edition: Schema.Struct({ ...named, publishedAt }),
  /** the charter itself is not in force any more */
  withdrawn: Schema.Boolean,
  /** whoever the question is shown to may look at the whole of the charter */
  open: Schema.Boolean,
  /** the same clause in the edition in force, where that is a later one */
  later: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      ...named,
      publishedAt,
      how: Schema.Literals(['changed', 'same', 'removed']),
      /** nothing where it is not in that edition any more */
      now: Schema.NullOr(Schema.Struct(said)),
    }),
  ),
})
/** a clause with the charter it is of */
const foundClause = Schema.Struct({
  ...said,
  charterId: Schema.String,
  charter: Schema.String,
})
const round = { params: Schema.Struct({ batchId: uuidInput }) }
/** the question a model is told of: as it stands on the page it is set up on, or as it is saved */
const asked = Schema.Union([candidateItem, Schema.Struct({ itemId: uuidInput })])
/** some clauses in an address, one after another */
const clauseIds = Schema.String.check(
  Schema.isPattern(/^[0-9a-f-]{36}(?:,[0-9a-f-]{36})*$/),
  Schema.isMaxLength(CLAUSES_MOST * 37),
)

export const clauseEndpoints = [
  HttpApiEndpoint.get('listRoundClauses', '/assessment/batches/:batchId/charter-clauses', {
    ...round,
    success: Schema.Struct({
      /** only the questions that go by any */
      questions: Schema.Array(
        Schema.Struct({ itemId: Schema.String, clauses: Schema.Array(boundClause) }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** some of them as a question that goes by them has them, whether or not one does */
  HttpApiEndpoint.get('describeClauses', '/assessment/batches/:batchId/charter-clauses/named', {
    ...round,
    query: Schema.Struct({ ids: clauseIds }),
    success: Schema.Struct({ clauses: Schema.Array(boundClause) }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** which clauses of another charter say the same as these, as far as that can be found */
  HttpApiEndpoint.get(
    'listClauseCounterparts',
    '/assessment/batches/:batchId/charter-clauses/counterparts',
    {
      ...round,
      query: Schema.Struct({ ids: clauseIds, to: uuidInput }),
      success: Schema.Struct({
        counterparts: Schema.Array(
          Schema.Struct({
            clauseId: Schema.String,
            counterpartId: Schema.NullOr(Schema.String),
          }),
        ),
      }),
      error: [BatchNotFound, AccessDenied, CharterNotFound],
    },
  ).middleware(Authenticated),
  /** the charters a round may refer to */
  HttpApiEndpoint.get('listRoundCharters', '/assessment/batches/:batchId/charters', {
    ...round,
    success: Schema.Struct({
      charters: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          editionId: Schema.String,
          /** the edition in force, and what that is called */
          ...named,
          title: Schema.String,
          code: Schema.NullOr(Schema.String),
          unit: Schema.String,
        }),
      ),
      /** whether a model may be asked which clauses have to do with a question */
      assisted: Schema.Boolean,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'listRoundCharterClauses',
    '/assessment/batches/:batchId/charters/:charterId/clauses',
    {
      params: Schema.Struct({ batchId: uuidInput, charterId: uuidInput }),
      /** missing for the edition in force */
      query: Schema.Struct({ edition: Schema.optional(uuidInput) }),
      success: Schema.Struct({ clauses: Schema.Array(clauseView) }),
      error: [BatchNotFound, AccessDenied, CharterNotFound],
    },
  ).middleware(Authenticated),
  /** the file one of them stands in, before any question goes by it */
  HttpApiEndpoint.get(
    'getRoundClauseOriginal',
    '/assessment/batches/:batchId/charter-clauses/:clauseId/original',
    {
      params: Schema.Struct({ batchId: uuidInput, clauseId: uuidInput }),
      success: original,
      error: [BatchNotFound, AccessDenied, CharterNotFound],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.get('findRoundClauses', '/assessment/batches/:batchId/charter-clauses/found', {
    ...round,
    query: Schema.Struct({ q: boundedText(300) }),
    success: Schema.Struct({
      clauses: Schema.Array(foundClause),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // which clauses a question is judged by, as a model proposes it from the
  // question as it stands on the page; it writes nothing
  HttpApiEndpoint.post('proposeClauses', '/assessment/batches/:batchId/charter-clauses/proposals', {
    ...round,
    payload: Schema.Struct({ question: asked }),
    success: Schema.Struct({
      clauses: Schema.Array(
        Schema.Struct({
          ...foundClause.fields,
          /** what of the question it has to do with */
          about: Schema.Union([
            Schema.Struct({ kind: Schema.Literal('field'), name: Schema.String }),
            Schema.Struct({ kind: Schema.Literal('worth') }),
            Schema.Struct({ kind: Schema.Literal('whole') }),
          ]),
        }),
      ),
    }),
    error: [BatchNotFound, ItemNotFound, AccessDenied, NoModel, BadRequest],
  }).middleware(Authenticated),
  // and the points to judge by that follow from what it goes by there
  HttpApiEndpoint.post(
    'proposeReviewPoints',
    '/assessment/batches/:batchId/review-points/proposals',
    {
      ...round,
      payload: Schema.Struct({
        question: asked,
        clauseIds: Schema.Array(uuidInput).check(Schema.isMaxLength(CLAUSES_MOST)),
        /** what it is judged by already */
        known: Schema.Array(boundedText(POINT_LENGTH_MOST)).check(Schema.isMaxLength(POINTS_MOST)),
      }),
      success: Schema.Struct({
        points: Schema.Array(
          Schema.Struct({
            kind: Schema.Literals(['condition', 'method']),
            text: Schema.String,
            from: Schema.Array(foundClause),
            odd: Schema.Boolean,
          }),
        ),
        /** what nothing it goes by says, and somebody has to */
        questions: Schema.Array(Schema.Struct({ about: Schema.String, why: Schema.String })),
      }),
      error: [BatchNotFound, ItemNotFound, AccessDenied, NoModel, BadRequest],
    },
  ).middleware(Authenticated),
] as const
