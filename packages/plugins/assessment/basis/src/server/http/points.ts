import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import { ReviewPoints } from '../../points/service.ts'
import { handlersOf } from './handler.ts'

export const pointHandlers = handlersOf({
  listReviewPoints: Effect.fn('assessmentBasis.listReviewPoints.handler')(function* ({ params }) {
    return yield* (yield* ReviewPoints).list(yield* CurrentUser, params.batchId)
  }),

  putRoundReviewPoints: Effect.fn('assessmentBasis.putRoundReviewPoints.handler')(function* ({
    params,
    payload,
  }) {
    const points = yield* ReviewPoints
    return yield* points.replace(yield* CurrentUser, params.batchId, null, payload)
  }),

  putQuestionReviewPoints: Effect.fn('assessmentBasis.putQuestionReviewPoints.handler')(function* ({
    params,
    payload,
  }) {
    const points = yield* ReviewPoints
    return yield* points.replace(yield* CurrentUser, params.batchId, params.itemId, payload)
  }),
})
