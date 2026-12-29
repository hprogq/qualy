import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import { BasisReading } from '../../reading/service.ts'
import { handlersOf } from './handler.ts'

export const readingHandlers = handlersOf({
  getQuestionBasis: Effect.fn('assessmentBasis.getQuestionBasis.handler')(function* ({ params }) {
    return yield* (yield* BasisReading).ofQuestion(yield* CurrentUser, params.itemId)
  }),

  lookUpForQuestion: Effect.fn('assessmentBasis.lookUpForQuestion.handler')(function* ({
    params,
    query,
  }) {
    const reading = yield* BasisReading
    return yield* reading.lookUpFor(yield* CurrentUser, params.itemId, {
      words: query.q,
      dictionaryId: query.dictionary,
    })
  }),

  getClauseOriginal: Effect.fn('assessmentBasis.getClauseOriginal.handler')(function* ({ params }) {
    const reading = yield* BasisReading
    return yield* reading.original(yield* CurrentUser, params.itemId, params.clauseId)
  }),

  getClaimBasis: Effect.fn('assessmentBasis.getClaimBasis.handler')(function* ({ params }) {
    return yield* (yield* BasisReading).ofClaim(yield* CurrentUser, params.instanceId)
  }),

  lookUpForClaim: Effect.fn('assessmentBasis.lookUpForClaim.handler')(function* ({
    params,
    query,
  }) {
    const reading = yield* BasisReading
    return yield* reading.lookUp(yield* CurrentUser, params.instanceId, {
      words: query.q,
      dictionaryId: query.dictionary,
    })
  }),

  listRowsForClaim: Effect.fn('assessmentBasis.listRowsForClaim.handler')(function* ({
    params,
    query,
  }) {
    const reading = yield* BasisReading
    return yield* reading.rows(yield* CurrentUser, params.instanceId, params.dictionaryId, query)
  }),
})
