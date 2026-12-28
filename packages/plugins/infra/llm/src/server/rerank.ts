import { Clock, Effect, Result, Schema } from 'effect'
import { AiError } from 'effect/ai'
import {
  Headers,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  type HttpClientError,
} from 'effect/http'

// Putting passages in the order in which they answer a question.
//
// No part of what OpenAI-compatible endpoints agree on: the request below is
// the one the providers of such models share, and where it is sent is each
// provider's own.

/** where a provider takes it, from the address its chat models are reached at */
export const rerankUrl = (apiUrl: string): string =>
  apiUrl.replace(/\/compatible-mode\/v1$/, '/compatible-api/v1')

const Answer = Schema.Struct({
  results: Schema.Array(Schema.Struct({ index: Schema.Int, relevance_score: Schema.Number })),
  usage: Schema.optionalKey(Schema.NullOr(Schema.Struct({ total_tokens: Schema.Int }))),
})

export interface Ranked {
  /** which of the passages, by where it stood among those given */
  readonly index: number
  /** how well it answers, from 0 to 1; comparable within one question only */
  readonly relevance: number
}

const failed = (reason: AiError.AiErrorReason) =>
  AiError.make({ module: 'Rerank', method: 'rank', reason })

const mapped = Effect.fnUntraced(function* (error: HttpClientError.HttpClientError) {
  const reason = error.reason
  if (reason._tag !== 'StatusCodeError') {
    return yield* failed(
      new AiError.NetworkError({
        reason:
          reason._tag === 'EncodeError' || reason._tag === 'InvalidUrlError'
            ? reason._tag
            : 'TransportError',
        method: error.request.method,
        url: error.request.url,
      }),
    )
  }
  const { status, headers } = reason.response
  if (status !== 429) return yield* failed(AiError.reasonFromHttpStatus({ status }))
  const after = headers['retry-after']
  const parsed = after === undefined ? undefined : Headers.parseRetryAfter(after)
  return yield* failed(
    new AiError.RateLimitError(
      parsed && Result.isSuccess(parsed)
        ? {
            retryAfter: Headers.retryAfterDelay(parsed.success, yield* Clock.currentTimeMillis),
          }
        : {},
    ),
  )
})

/** one question, with every passage it is to be held against */
export const rank = Effect.fnUntraced(function* (
  client: HttpClient.HttpClient,
  input: {
    readonly model: string
    readonly query: string
    readonly documents: readonly string[]
    readonly top: number
  },
) {
  const answer = yield* HttpClientRequest.post('/reranks').pipe(
    HttpClientRequest.bodyJsonUnsafe({
      model: input.model,
      query: input.query,
      documents: input.documents,
      top_n: input.top,
    }),
    HttpClient.filterStatusOk(client).execute,
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer)),
    Effect.catchTags({
      HttpClientError: mapped,
      SchemaError: (error) =>
        Effect.fail(failed(new AiError.InvalidOutputError({ description: error.message }))),
    }),
  )
  const known = answer.results.filter(({ index }) => index >= 0 && index < input.documents.length)
  return {
    ranked: known.map(({ index, relevance_score }): Ranked => ({
      index,
      relevance: relevance_score,
    })),
    tokens: answer.usage?.total_tokens,
  }
})
