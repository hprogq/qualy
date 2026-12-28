import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import { basisApiGroup } from '../api.ts'
import { ReviewPoints } from '../points/service.ts'

export const basisApiHandlers = HttpApiBuilder.group(
  Api.local(basisApiGroup),
  'assessmentBasis',
  (handlers) =>
    handlers
      .handle(
        'listReviewPoints',
        Effect.fn('assessmentBasis.listReviewPoints.handler')(function* ({ params }) {
          return yield* (yield* ReviewPoints).list(yield* CurrentUser, params.batchId)
        }),
      )
      .handle(
        'putRoundReviewPoints',
        Effect.fn('assessmentBasis.putRoundReviewPoints.handler')(function* ({ params, payload }) {
          const points = yield* ReviewPoints
          return yield* points.replace(yield* CurrentUser, params.batchId, null, payload)
        }),
      )
      .handle(
        'putQuestionReviewPoints',
        Effect.fn('assessmentBasis.putQuestionReviewPoints.handler')(function* ({
          params,
          payload,
        }) {
          const points = yield* ReviewPoints
          return yield* points.replace(yield* CurrentUser, params.batchId, params.itemId, payload)
        }),
      ),
)
