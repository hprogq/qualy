import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Charters } from '../../charters/service.ts'
import { clauseDto } from './charters.ts'
import { handlersOf } from './handler.ts'

export const clauseHandlers = handlersOf({
  listRoundClauses: Effect.fn('assessmentBasis.listRoundClauses.handler')(function* ({ params }) {
    return { questions: yield* (yield* Charters).bound(yield* CurrentUser, params.batchId) }
  }),

  putQuestionClauses: Effect.fn('assessmentBasis.putQuestionClauses.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.bind(yield* CurrentUser, params.batchId, params.itemId, payload)
  }),

  followCharterEdition: Effect.fn('assessmentBasis.followCharterEdition.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.follow(yield* CurrentUser, params.batchId, params.itemId, payload)
  }),

  listClauseCounterparts: Effect.fn('assessmentBasis.listClauseCounterparts.handler')(function* ({
    params,
    query,
  }) {
    const charters = yield* Charters
    return {
      counterparts: yield* charters.counterparts(
        yield* CurrentUser,
        params.batchId,
        params.itemId,
        query,
      ),
    }
  }),

  listRoundCharters: Effect.fn('assessmentBasis.listRoundCharters.handler')(function* ({ params }) {
    return yield* (yield* Charters).choices(yield* CurrentUser, params.batchId)
  }),

  listRoundCharterClauses: Effect.fn('assessmentBasis.listRoundCharterClauses.handler')(function* ({
    params,
  }) {
    const clauses = yield* (yield* Charters).clausesFor(
      yield* CurrentUser,
      params.batchId,
      params.charterId,
    )
    return { clauses: clauses.map(clauseDto) }
  }),

  findRoundClauses: Effect.fn('assessmentBasis.findRoundClauses.handler')(function* ({
    params,
    query,
  }) {
    return { clauses: yield* (yield* Charters).find(yield* CurrentUser, params.batchId, query.q) }
  }),

  proposeQuestionClauses: Effect.fn('assessmentBasis.proposeQuestionClauses.handler')(function* ({
    params,
  }) {
    const charters = yield* Charters
    return {
      clauses: yield* charters.related(yield* CurrentUser, params.batchId, params.itemId),
    }
  }),

  proposeReviewPoints: Effect.fn('assessmentBasis.proposeReviewPoints.handler')(function* ({
    params,
  }) {
    const charters = yield* Charters
    return yield* charters.draftPoints(yield* CurrentUser, params.batchId, params.itemId)
  }),
})
