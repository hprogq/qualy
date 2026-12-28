import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { BadRequest, boundedText, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { ReviewPointsChanged } from '../errors.ts'

const kind = Schema.Literals(['condition', 'method'])

export const pointList = Schema.Struct({
  points: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      kind,
      text: Schema.String,
      changedAt: Schema.String,
      /** who wrote it, as they are called now */
      changedBy: Schema.NullOr(Schema.String),
    }),
  ),
  /** which list this is, handed back with the next one; null for one with nothing on it */
  token: Schema.NullOr(Schema.String),
})

const wish = Schema.Struct({
  token: Schema.NullOr(Schema.String),
  points: Schema.Array(
    Schema.Struct({
      /** one that is on the list already, whatever it says now */
      id: Schema.optional(uuidInput),
      kind,
      text: boundedText(1000).check(Schema.isPattern(/\S/)),
    }),
  ).check(Schema.isMaxLength(60)),
})

const errors = [BatchNotFound, ItemNotFound, AccessDenied, ReviewPointsChanged, BadRequest] as const

export const pointEndpoints = [
  // both kinds of lists of a round, for whoever runs it
  HttpApiEndpoint.get('listReviewPoints', '/assessment/batches/:batchId/review-points', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      round: pointList,
      /** only the questions that have any */
      questions: Schema.Array(Schema.Struct({ itemId: Schema.String, ...pointList.fields })),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putRoundReviewPoints', '/assessment/batches/:batchId/review-points', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: wish,
    success: pointList,
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.put(
    'putQuestionReviewPoints',
    '/assessment/batches/:batchId/items/:itemId/review-points',
    {
      params: Schema.Struct({ batchId: uuidInput, itemId: uuidInput }),
      payload: wish,
      success: pointList,
      error: errors,
    },
  ).middleware(Authenticated),
] as const
