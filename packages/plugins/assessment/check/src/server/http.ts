import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import { checkApiGroup } from '../api.ts'
import { CheckDecisions, type ChoiceView } from './deciding.ts'

const wire = ({ madeAt, ...choice }: ChoiceView) => ({
  ...choice,
  madeAt: madeAt?.toISOString() ?? null,
})

export const checkApiHandlers = HttpApiBuilder.group(
  Api.local(checkApiGroup),
  'assessmentCheck',
  (handlers) =>
    handlers
      .handle(
        'getCheckChoice',
        Effect.fn('assessmentCheck.choice.handler')(function* ({ params }) {
          const decisions = yield* CheckDecisions
          return wire(
            yield* decisions.choice(yield* CurrentUser, params.batchId, yield* requestLocale),
          )
        }),
      )
      .handle(
        'putCheckChoice',
        Effect.fn('assessmentCheck.choose.handler')(function* ({ params, payload }) {
          const decisions = yield* CheckDecisions
          return wire(
            yield* decisions.choose(
              yield* CurrentUser,
              params.batchId,
              payload,
              yield* requestLocale,
            ),
          )
        }),
      )
      .handle(
        'getCheckPolicy',
        Effect.fn('assessmentCheck.policy.handler')(function* ({ params }) {
          return yield* (yield* CheckDecisions).policy(yield* CurrentUser, params.batchId)
        }),
      )
      .handle(
        'putCheckPolicy',
        Effect.fn('assessmentCheck.decide.handler')(function* ({ params, payload }) {
          return yield* (yield* CheckDecisions).decide(
            yield* CurrentUser,
            params.batchId,
            payload.enabled,
          )
        }),
      ),
)
