import { Effect } from 'effect'
import type { LanguageModel } from 'effect/ai'
import type { HttpClient } from 'effect/http'
import * as OpenAiClient from '@effect/ai-openai-compat/OpenAiClient'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { PROFILES, type ModelProfile } from '../profiles.ts'
import type { LlmSettings } from './config.ts'
import { makePace, noPace, type Pace } from './pace.ts'
import { rank, rerankUrl } from './rerank.ts'

// How each model of the table is reached, for the providers this deployment
// has a key to.

export interface Reach {
  readonly pace: Pace
  readonly chat?: LanguageModel.LanguageModel
  readonly embed?: (texts: readonly string[]) => ReturnType<OpenAiClient.Service['createEmbedding']>
  readonly rank?: (input: {
    readonly query: string
    readonly documents: readonly string[]
    readonly top: number
  }) => ReturnType<typeof rank>
}

export const buildReaches = (
  settings: LlmSettings,
): Effect.Effect<ReadonlyMap<string, Reach>, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const reaches = new Map<string, Reach>()
    for (const profile of PROFILES) {
      const access = settings.providers.get(profile.provider)
      if (access === undefined || 'refusal' in access) continue
      const { apiKey, apiUrl } = access
      const pace = profile.perMinute === null ? noPace : makePace(profile.perMinute)
      reaches.set(profile.code, { pace, ...(yield* reachOf(profile, apiKey, apiUrl)) })
    }
    return reaches
  })

const reachOf = Effect.fnUntraced(function* (
  profile: ModelProfile,
  apiKey: Extract<OpenAiClient.Options['apiKey'], object>,
  apiUrl: string,
) {
  const { model, requestExtras } = profile
  if (profile.kind === 'rerank') {
    const { client } = yield* OpenAiClient.make({ apiKey, apiUrl: rerankUrl(apiUrl) })
    return { rank: (input) => rank(client, { model, ...input }) } satisfies Partial<Reach>
  }
  const client = yield* OpenAiClient.make({ apiKey, apiUrl })
  if (profile.kind === 'embedding') {
    return {
      embed: (texts) => client.createEmbedding({ ...requestExtras, model, input: [...texts] }),
    } satisfies Partial<Reach>
  }
  return {
    chat: yield* OpenAiLanguageModel.make({ model, config: { ...requestExtras } }).pipe(
      Effect.provideService(OpenAiClient.OpenAiClient, client),
    ),
  } satisfies Partial<Reach>
})
