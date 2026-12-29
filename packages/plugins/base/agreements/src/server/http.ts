import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser } from '@qualy/auth-contract/session'
import { agreementsApiGroup } from '../api.ts'
import { OwnAgreements } from './own.ts'

export const agreementsApiHandlers = HttpApiBuilder.group(
  Api.local(agreementsApiGroup),
  'agreements',
  (handlers) =>
    handlers
      .handle(
        'listSelfAgreements',
        Effect.fn('agreements.list.handler')(function* () {
          const own = yield* OwnAgreements
          return { agreements: yield* own.of(yield* CurrentUser, yield* requestLocale) }
        }),
      )
      .handle(
        'getSelfAgreementsLapsed',
        Effect.fn('agreements.lapsed.handler')(function* () {
          const own = yield* OwnAgreements
          return { lapsed: yield* own.lapsed(yield* CurrentUser) }
        }),
      )
      .handle(
        'putSelfAgreement',
        Effect.fn('agreements.answer.handler')(function* ({ params, payload }) {
          const own = yield* OwnAgreements
          return yield* own.answer(yield* CurrentUser, params.code, payload, yield* requestLocale)
        }),
      ),
)
