import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentDisplayName, CurrentUser } from '@qualy/auth-contract/session'
import { assistantApi } from '../api.ts'
import { Conversations } from './conversations.ts'

/** who asks, of whom, and in which language the answer is */
const asked = Effect.all({ service: Conversations, as: CurrentUser, locale: requestLocale })

export const apiHandlers = HttpApiBuilder.group(Api.local(assistantApi), 'assistant', (handlers) =>
  handlers
    .handle('listAbilities', () =>
      asked.pipe(Effect.flatMap(({ service, as, locale }) => service.abilities(as, locale))),
    )
    .handle('withholdAbility', ({ params }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.withhold(as, params.code))),
    )
    .handle('prepareText', ({ payload }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.prepareText(as, payload))),
    )
    .handle('completeText', ({ params }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.completeText(as, params.id))),
    )
    .handle('listConversations', ({ query }) =>
      Effect.gen(function* () {
        const { service, as } = yield* asked
        return { ...(yield* service.list(as, query)), displayName: yield* CurrentDisplayName }
      }),
    )
    .handle('createConversation', ({ payload }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.create(as, payload.carryFrom))),
    )
    .handle('getConversation', ({ params, query }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) =>
          service.get(
            as,
            params.id,
            locale,
            query.since === undefined ? undefined : Number(query.since),
          ),
        ),
      ),
    )
    .handle('renameConversation', ({ params, payload }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.rename(as, params.id, payload))),
    )
    .handle('removeConversation', ({ params }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.remove(as, params.id))),
    )
    .handle('sendMessage', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) => service.send(as, params.id, payload, locale)),
      ),
    )
    .handle('getFile', ({ params }) =>
      asked.pipe(
        Effect.flatMap(({ service, as }) =>
          service.file(as, params.id, params.message, Number(params.file) - 1),
        ),
      ),
    )
    .handle('answerQuestions', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) => service.answer(as, params.id, payload, locale)),
      ),
    )
    .handle('cancelTurn', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as }) => service.cancel(as, params.id, payload.turnId)),
      ),
    )
    .handle('permitAbility', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) => service.permit(as, params.id, payload, locale)),
      ),
    )
    .handle('getChange', ({ params }) =>
      asked.pipe(
        Effect.flatMap(({ service, as }) => service.detail(as, params.id, Number(params.change))),
      ),
    )
    .handle('decideChange', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) =>
          service.decide(
            as,
            params.id,
            Number(params.change),
            { choice: payload.decision, leaveOut: payload.leaveOut },
            locale,
          ),
        ),
      ),
    )
    .handle('checkChange', ({ params }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) =>
          service.check(as, params.id, Number(params.change), locale),
        ),
      ),
    )
    .handle('revokeGrant', ({ params }) =>
      asked.pipe(
        Effect.flatMap(({ service, as }) =>
          service.revokeGrant(as, params.id, Number(params.change)),
        ),
      ),
    ),
)
