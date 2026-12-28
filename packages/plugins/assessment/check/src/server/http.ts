import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import { checkApiGroup } from '../api.ts'
import { CheckDecisions, type ChoiceView, type PolicyView } from './deciding.ts'

const wire = ({ madeAt, ...choice }: ChoiceView) => ({
  ...choice,
  madeAt: madeAt?.toISOString() ?? null,
})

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
        'getCheckChoice',
        Effect.fn('assessmentCheck.choice.handler')(function* ({ params }) {
          const decisions = yield* CheckDecisions
          const mine = yield* decisions.choice(
            yield* CurrentUser,
            params.batchId,
            yield* requestLocale,
          )
          return { mine: mine === null ? null : wire(mine) }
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
              payload.enabled,
              yield* requestLocale,
            ),
          )
        }),
      ),
)
