import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import { checkApiGroup } from '../api.ts'
import { CheckDecisions, type PolicyView } from './deciding.ts'

/** how many rounds a page of them holds, unless somebody says */
const ROUNDS = 30

const policyWire = ({ filingFrom, ...policy }: PolicyView) => ({
  ...policy,
  filingFrom: filingFrom?.toISOString() ?? null,
})

export const checkApiHandlers = HttpApiBuilder.group(
  Api.local(checkApiGroup),
  'assessmentCheck',
  (handlers) =>
    handlers
      .handle(
        'getCheckPolicy',
        Effect.fn('assessmentCheck.policy.handler')(function* ({ params }) {
          const decisions = yield* CheckDecisions
          return policyWire(
            yield* decisions.policy(yield* CurrentUser, params.batchId, yield* requestLocale),
          )
        }),
      )
      .handle(
        'putCheckPolicy',
        Effect.fn('assessmentCheck.decide.handler')(function* ({ params, payload }) {
          const decisions = yield* CheckDecisions
          return policyWire(
            yield* decisions.decide(
              yield* CurrentUser,
              params.batchId,
              payload,
              yield* requestLocale,
            ),
          )
        }),
      )
      .handle(
        'listCheckRounds',
        Effect.fn('assessmentCheck.rounds.handler')(function* ({ params, query }) {
          const decisions = yield* CheckDecisions
          const [page, limit] = [pageNumber(query.page), pageSize(query.limit, ROUNDS)]
          const found = yield* decisions.rounds(yield* CurrentUser, params.batchId, {
            search: query.search?.trim() ?? '',
            page,
            limit,
          })
          return { ...found, page, pageSize: limit }
        }),
      ),
)
