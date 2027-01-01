import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { requestLocale } from '@qualy/api-kit/locale'
import { Api } from '@qualy/api-kit/plugin'
import { LIVE_CLOSE } from '@qualy/api-kit/live-socket'
import { liveRecord, serveLive } from '@qualy/auth-contract/live'
import { CurrentDisplayName, CurrentUser } from '@qualy/auth-contract/session'
import { assistantApi } from '../api.ts'
import { WORDS_SUBPROTOCOL } from '../words.ts'
import { Conversations } from './conversations.ts'
import { hereFor } from './here.ts'
import { broughtBy, materialsFor } from './materials.ts'
import { openedPage } from './where.ts'

const record = liveRecord('qualy.assistant.live', 'assistant live')

/** who asks, of whom, and in which language the answer is */
const asked = Effect.all({ service: Conversations, as: CurrentUser, locale: requestLocale })

export const apiHandlers = HttpApiBuilder.group(Api.local(assistantApi), 'assistant', (handlers) =>
  handlers
    .handle('listAbilities', () =>
      Effect.gen(function* () {
        const { service, as, locale } = yield* asked
        const abilities = yield* service.abilities(as, locale)
        return { ...abilities, materials: yield* materialsFor(as, locale) }
      }),
    )
    .handle('getHere', ({ query }) =>
      Effect.gen(function* () {
        const { as, locale } = yield* asked
        return { reader: yield* CurrentDisplayName, ...(yield* hereFor(as, locale, query)) }
      }),
    )
    .handle('withholdAbility', ({ params }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.withhold(as, params.code))),
    )
    .handle('prepareFile', ({ payload }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.prepareFile(as, payload))),
    )
    .handle('completeFile', ({ params }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.completeFile(as, params.id))),
    )
    .handle('listConversations', ({ query }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.list(as, query))),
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
    .handleRaw('followTurn', ({ params, query }) =>
      Effect.gen(function* () {
        const service = yield* Conversations
        return yield* serveLive({
          subprotocol: WORDS_SUBPROTOCOL,
          seats: service.seats,
          record,
          standing: (as) => service.hears(as, params.id),
          listen: ({ principal }) => service.follow(principal, params.id, query.turn, query.locale),
          ended: { code: LIVE_CLOSE.over, reason: 'over' },
        })
      }),
    )
    .handle('renameConversation', ({ params, payload }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.rename(as, params.id, payload))),
    )
    .handle('removeConversation', ({ params }) =>
      asked.pipe(Effect.flatMap(({ service, as }) => service.remove(as, params.id))),
    )
    .handle('sendMessage', ({ params, payload: { page, materials = [], ...said } }) =>
      Effect.gen(function* () {
        const { service, as, locale } = yield* asked
        const opened = page && (yield* openedPage({ principal: as, locale }, page))
        const brought = yield* broughtBy(as, locale, materials)
        return yield* service.send(as, params.id, { ...said, page: opened, brought }, locale)
      }),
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
    .handle('retryTurn', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) => service.again(as, params.id, payload, locale)),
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
    .handle('getChange', ({ params, query }) =>
      asked.pipe(
        Effect.flatMap(({ service, as }) =>
          service.detail(as, params.id, Number(params.change), Number(query.line ?? 1)),
        ),
      ),
    )
    .handle('decideChange', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) =>
          service.decide(
            as,
            params.id,
            Number(params.change),
            { choice: payload.decision, leaveOut: payload.leaveOut, only: payload.only },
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
    .handle('madeChange', ({ params, payload }) =>
      asked.pipe(
        Effect.flatMap(({ service, as, locale }) =>
          service.made(as, params.id, Number(params.change), payload, locale),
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
