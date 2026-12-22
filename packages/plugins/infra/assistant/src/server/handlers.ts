import { requestLocale } from '@qualy/api-kit/locale'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { CurrentUser, CurrentDisplayName } from '@qualy/auth-contract/session'
import { assistantApi } from '../api.ts'
import { Assistant } from './index.ts'
export const apiHandlers = HttpApiBuilder.group(Api.local(assistantApi), 'assistant', (h) =>
  h
    .handle('listCapabilities', () =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).listCapabilities(yield* CurrentUser, yield* requestLocale)
      }),
    )
    .handle('revokeCapability', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).revokeCapability(yield* CurrentUser, params.code)
      }),
    )
    .handle('resolveCapability', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).resolveCapability(
          yield* CurrentUser,
          params.id,
          payload,
          yield* requestLocale,
        )
      }),
    )
    .handle('prepareText', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).prepareText(yield* CurrentUser, payload)
      }),
    )
    .handle('completeText', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).completeText(yield* CurrentUser, params.id)
      }),
    )
    .handle('listConversations', ({ query }) =>
      Effect.gen(function* () {
        const page = yield* (yield* Assistant).list(yield* CurrentUser, query)
        return { ...page, displayName: yield* CurrentDisplayName }
      }),
    )
    .handle('createConversation', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).create(yield* CurrentUser, payload.carryFrom)
      }),
    )
    .handle('getConversation', ({ params, query }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).get(
          yield* CurrentUser,
          params.id,
          Number(query.after ?? 0),
          yield* requestLocale,
        )
      }),
    )
    .handle('renameConversation', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).rename(yield* CurrentUser, params.id, payload)
      }),
    )
    .handle('sendMessage', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).send(
          yield* CurrentUser,
          params.id,
          payload,
          yield* requestLocale,
        )
      }),
    )
    .handle('answerQuestions', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).send(
          yield* CurrentUser,
          params.id,
          payload,
          yield* requestLocale,
        )
      }),
    )
    .handle('cancelTurn', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).cancel(yield* CurrentUser, params.id, payload.turnId)
      }),
    )
    .handle('removeConversation', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).cancel(yield* CurrentUser, params.id)
      }),
    )
    .handle('resolveCreation', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).resolveCreation(
          yield* CurrentUser,
          params.id,
          payload,
          yield* requestLocale,
        )
      }),
    )
    .handle('reportProposal', ({ params, payload }) =>
      Effect.gen(function* () {
        return yield* (yield* Assistant).report(
          yield* CurrentUser,
          params.id,
          payload,
          yield* requestLocale,
        )
      }),
    ),
)
