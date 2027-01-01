import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { featuresApi } from '../api.ts'
import { LlmFeatures } from './features.ts'
import { PersonalAllowances } from './personal.ts'

export const featureHandlers = HttpApiBuilder.group(Api.local(featuresApi), 'llmFeatures', (h) =>
  h
    .handle('settings', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.settings(yield* CurrentUser, yield* requestLocale)
      }),
    )
    .handle('attention', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.attention(yield* CurrentUser)
      }),
    )
    .handle('previewSettings', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.preview(
          yield* CurrentUser,
          payload,
          yield* requestLocale,
        )
      }),
    )
    .handle('changeSettings', ({ payload }) =>
      Effect.gen(function* () {
        const { digest, accepted, ...operation } = payload
        return yield* (yield* LlmFeatures).admin.change(
          yield* CurrentUser,
          {
            ...operation,
            ...(accepted && digest ? { digest } : {}),
          },
          yield* requestLocale,
        )
      }),
    )
    .handle('changes', ({ query }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.changes(yield* CurrentUser, query)
      }),
    )
    .handle('agreement', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.agreement(yield* CurrentUser)
      }),
    )
    .handle('use', ({ query }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.use(yield* CurrentUser, query.zone)
      }),
    )
    .handle('reach', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.reach(yield* CurrentUser)
      }),
    )
    .handle('snapshot', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.bodies(yield* CurrentUser, params.id)
      }),
    )
    .handle('ownAllowance', () =>
      Effect.gen(function* () {
        const personal = yield* PersonalAllowances
        return { allowance: yield* personal.own(yield* CurrentUser) }
      }),
    )
    .handle('personAllowance', ({ params }) =>
      Effect.gen(function* () {
        const personal = yield* PersonalAllowances
        return { allowance: yield* personal.of(yield* CurrentUser, params.userId) }
      }),
    )
    .handle('resetAllowance', ({ params }) =>
      Effect.gen(function* () {
        yield* (yield* PersonalAllowances).reset(yield* CurrentUser, params.userId)
        return { ok: true as const }
      }),
    )
    .handle('limitAllowance', ({ params, payload }) =>
      Effect.gen(function* () {
        const personal = yield* PersonalAllowances
        yield* personal.limit(yield* CurrentUser, params.userId, payload.limited)
        return { ok: true as const }
      }),
    )
    .handle('exempted', ({ query }) =>
      Effect.gen(function* () {
        return yield* (yield* PersonalAllowances).exempted(yield* CurrentUser, query)
      }),
    )
    .handle('notice', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).info(
          yield* CurrentUser,
          params.code,
          yield* requestLocale,
        )
      }),
    )
    .handle('deployment', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).deployment(yield* CurrentUser, params.code)
      }),
    )
    .handle('start', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).info(
          yield* CurrentUser,
          payload.code,
          yield* requestLocale,
          payload.digest,
        )
      }),
    ),
)
