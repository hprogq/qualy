import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { Bound } from '../../charters/binding.ts'
import { Charters } from '../../charters/service.ts'
import { clauseDto } from './charters.ts'
import { handlersOf } from './handler.ts'

const at = (time: Date | null) => time?.toISOString() ?? null

const boundDto = ({ edition, later, ...clause }: Bound) => ({
  ...clause,
  edition: { ...edition, publishedAt: at(edition.publishedAt) },
  later: later === null ? null : { ...later, publishedAt: at(later.publishedAt) },
})

export const clauseHandlers = handlersOf({
  listRoundClauses: Effect.fn('assessmentBasis.listRoundClauses.handler')(function* ({ params }) {
    const questions = yield* (yield* Charters).bound(yield* CurrentUser, params.batchId)
    return {
      questions: questions.map(({ itemId, clauses }) => ({
        itemId,
        clauses: clauses.map(boundDto),
      })),
    }
  }),

  describeClauses: Effect.fn('assessmentBasis.describeClauses.handler')(function* ({
    params,
    query,
  }) {
    const charters = yield* Charters
    const clauses = yield* charters.named(yield* CurrentUser, params.batchId, query.ids.split(','))
    return { clauses: clauses.map(boundDto) }
  }),

  listClauseCounterparts: Effect.fn('assessmentBasis.listClauseCounterparts.handler')(function* ({
    params,
    query,
  }) {
    const charters = yield* Charters
    return {
      counterparts: yield* charters.counterparts(yield* CurrentUser, params.batchId, {
        clauseIds: query.ids.split(','),
        to: query.to,
      }),
    }
  }),

  listRoundCharters: Effect.fn('assessmentBasis.listRoundCharters.handler')(function* ({ params }) {
    return yield* (yield* Charters).choices(yield* CurrentUser, params.batchId)
  }),

  listRoundCharterClauses: Effect.fn('assessmentBasis.listRoundCharterClauses.handler')(function* ({
    params,
    query,
  }) {
    const clauses = yield* (yield* Charters).clausesFor(
      yield* CurrentUser,
      params.batchId,
      params.charterId,
      query.edition,
    )
    return { clauses: clauses.map(clauseDto) }
  }),

  getRoundClauseOriginal: Effect.fn('assessmentBasis.getRoundClauseOriginal.handler')(function* ({
    params,
  }) {
    const charters = yield* Charters
    return yield* charters.originalFor(yield* CurrentUser, params.batchId, params.clauseId)
  }),

  findRoundClauses: Effect.fn('assessmentBasis.findRoundClauses.handler')(function* ({
    params,
    query,
  }) {
    return { clauses: yield* (yield* Charters).find(yield* CurrentUser, params.batchId, query.q) }
  }),

  proposeClauses: Effect.fn('assessmentBasis.proposeClauses.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return {
      clauses: yield* charters.related(yield* CurrentUser, params.batchId, payload.question),
    }
  }),

  proposeReviewPoints: Effect.fn('assessmentBasis.proposeReviewPoints.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.draftPoints(yield* CurrentUser, params.batchId, payload)
  }),
})
