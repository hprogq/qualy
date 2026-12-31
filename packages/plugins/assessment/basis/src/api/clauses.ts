import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { BadRequest, boundedText, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterNotFound, NoModel, ReviewPointsChanged } from '../errors.ts'
import { CLAUSES_MOST } from '../question/words.ts'
import { calledView, clauseView } from './charters.ts'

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
const boundClause = Schema.Struct({
  ...said,
  charterId: Schema.String,
  charter: Schema.String,
  code: Schema.NullOr(Schema.String),
  /** the edition the question goes by */
  edition: Schema.Struct(named),
  /** the charter itself is not in force any more */
  withdrawn: Schema.Boolean,
  /** whoever the question is shown to may look at the whole of the charter */
  open: Schema.Boolean,
  /** the same clause in the edition in force, where that is a later one */
  later: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      ...named,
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
const boundList = Schema.Struct({
  clauses: Schema.Array(boundClause),
  /** which list this is, handed back with the next one; null for one with nothing on it */
  token: Schema.NullOr(Schema.String),
})
const round = { params: Schema.Struct({ batchId: uuidInput }) }
const question = { params: Schema.Struct({ batchId: uuidInput, itemId: uuidInput }) }

export const clauseEndpoints = [
  HttpApiEndpoint.get('listRoundClauses', '/assessment/batches/:batchId/charter-clauses', {
    ...round,
    success: Schema.Struct({
      /** only the questions that go by any */
      questions: Schema.Array(Schema.Struct({ itemId: Schema.String, ...boundList.fields })),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.put(
    'putQuestionClauses',
    '/assessment/batches/:batchId/items/:itemId/charter-clauses',
    {
      ...question,
      payload: Schema.Struct({
        token: Schema.NullOr(Schema.String),
        clauseIds: Schema.Array(uuidInput).check(Schema.isMaxLength(CLAUSES_MOST)),
      }),
      success: boundList,
      error: [BatchNotFound, ItemNotFound, AccessDenied, ReviewPointsChanged, BadRequest],
    },
  ).middleware(Authenticated),
  // all it goes by of a charter goes over to the edition in force, or stays where it is
  HttpApiEndpoint.post(
    'followCharterEdition',
    '/assessment/batches/:batchId/items/:itemId/charter-clauses/updates',
    {
      ...question,
      payload: Schema.Struct({
        charterId: uuidInput,
        /** the edition that was looked at */
        editionId: uuidInput,
        follow: Schema.Boolean,
      }),
      success: boundList,
      error: [BatchNotFound, ItemNotFound, AccessDenied, ReviewPointsChanged],
    },
  ).middleware(Authenticated),
  /** which clauses of another charter say the same as those it goes by of one, as far as that can be found */
  HttpApiEndpoint.get(
    'listClauseCounterparts',
    '/assessment/batches/:batchId/items/:itemId/charter-clauses/counterparts',
    {
      ...question,
      query: Schema.Struct({ from: uuidInput, to: uuidInput }),
      success: Schema.Struct({
        counterparts: Schema.Array(
          Schema.Struct({
            clauseId: Schema.String,
            counterpartId: Schema.NullOr(Schema.String),
          }),
        ),
      }),
      error: [BatchNotFound, ItemNotFound, AccessDenied, CharterNotFound],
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
      success: Schema.Struct({ clauses: Schema.Array(clauseView) }),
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
  // which clauses a question is judged by, as a model proposes it; it writes nothing
  HttpApiEndpoint.post(
    'proposeQuestionClauses',
    '/assessment/batches/:batchId/items/:itemId/charter-clauses/proposals',
    {
      ...question,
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
      error: [BatchNotFound, ItemNotFound, AccessDenied, NoModel],
    },
  ).middleware(Authenticated),
  // and the points to judge by that follow from the ones it goes by
  HttpApiEndpoint.post(
    'proposeReviewPoints',
    '/assessment/batches/:batchId/items/:itemId/review-points/proposals',
    {
      ...question,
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
      error: [BatchNotFound, ItemNotFound, AccessDenied, NoModel],
    },
  ).middleware(Authenticated),
] as const
