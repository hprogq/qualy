import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import { BasisReading } from '../../reading/service.ts'
import { handlersOf } from './handler.ts'
import { pictureResponse, SIDE } from './picture.ts'

export const readingHandlers = handlersOf({
  listQuestionClauses: Effect.fn('assessmentBasis.listQuestionClauses.handler')(function* ({
    params,
  }) {
    const reading = yield* BasisReading
    return { clauses: yield* reading.clauses(yield* CurrentUser, params.itemId) }
  }),

  getClauseOriginal: Effect.fn('assessmentBasis.getClauseOriginal.handler')(function* ({ params }) {
    const reading = yield* BasisReading
    return yield* reading.original(yield* CurrentUser, params.itemId, params.clauseId)
  }),

  getClausePicture: Effect.fn('assessmentBasis.getClausePicture.handler')(function* ({
    params,
    query,
  }) {
    const reading = yield* BasisReading
    const jpeg = yield* reading.picture(
      yield* CurrentUser,
      params.itemId,
      params.clauseId,
      Number(params.number),
      query.side === undefined ? SIDE : Number(query.side),
    )
    return pictureResponse(jpeg)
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
})
