import { Deferred, Effect, Layer, Redacted } from 'effect'
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http'
import { profileByCode, type ModelProfile, type ProviderCode } from '../profiles.ts'
import { creditMicros, type LlmSettings, type ProviderAccess } from '../server/config.ts'

// A stand-in for a model: a provider that answers over a scripted HttpClient.
//
// Everything between the service and the wire runs for real - the request the
// compat client builds, the usage it reads, the decoder that rejects an
// answer - and only the network is replaced.

/** where a provider answers in a test, with a key nobody checks */
export const testAccess: ProviderAccess = {
  apiUrl: 'https://provider.test/v1',
  apiKey: Redacted.make('k'),
}

/** the model of this name as one that may have nothing about people */
export const withoutPeople = (code: string): ModelProfile => {
  const profile = profileByCode(code)!
  return { ...profile, dataClasses: profile.dataClasses.filter((one) => one !== 'personal') }
}

/**
 * What a deployment with one provider and nothing else said of it comes to.
 * Its models may have nothing about people: a suite that sends such things
 * says so, and what becomes of them elsewhere can be told.
 */
export const testSettings = (overrides: Partial<LlmSettings> = {}): LlmSettings => {
  const settings: LlmSettings = {
    environment: 'development',
    operator: undefined,
    madeUp: false,
    defaultProfile: withoutPeople('bailian/qwen4-max'),
    kindProfiles: {
      embedding: withoutPeople('bailian/qwen3.7-text-embedding'),
      rerank: withoutPeople('bailian/qwen3.7-text-rerank'),
    },
    featureProfiles: new Map(),
    spareProfiles: new Map(),
    providers: new Map<ProviderCode, ProviderAccess>([['bailian', testAccess]]),
    budgets: {
      callMicros: creditMicros(400),
      tenantMicros: creditMicros(10_000),
      personMicros: creditMicros(10_000),
      tenantWindowDays: 30,
    },
    concurrency: 4,
    backgroundConcurrency: 4,
    backgroundUploadBytes: null,
    timeoutMs: 30_000,
    queueTimeoutMs: 30_000,
  }
  return { ...settings, ...overrides }
}

/** one scripted answer from the provider */
export type ProviderReply =
  | {
      /** the assistant message content, usually JSON text */
      readonly calls?: readonly { id: string; name: string; params: unknown }[]
      /** a stream that breaks off without a word, or an answer that ran into its limit */
      readonly incomplete?: true | 'length'
      readonly content: string
      /** in a stream, the rest of it: it comes once the effect completes, and all that ends the stream after it */
      readonly later?: {
        readonly content?: string
        /** so many letters at the end of what the last call is made with */
        readonly held?: number
        readonly after: Effect.Effect<void>
      }
      /** omit to answer without a usage block */
      readonly usage?: {
        readonly prompt: number
        readonly completion: number
        readonly cached?: number
      }
    }
  | {
      readonly status: number
      readonly error?: { readonly code: string; readonly message: string }
      readonly headers?: Readonly<Record<string, string>>
    }
  /** what is not a chat completion, answered as it stands */
  | { readonly body: unknown }
  | { readonly transportFailure: true }

export interface RecordedRequest {
  readonly url: string
  readonly body: Record<string, unknown>
}

export interface ScriptOptions {
  /**
   * Holds the request with this index (from 0) after it is recorded and
   * before it is answered, until the effect returned completes: a test's way
   * to keep calls out at once, or to change the world while one is out.
   */
  readonly hold?: (index: number) => Effect.Effect<void> | undefined
}

/**
 * An HttpClient that answers chat completions from a script, in order, and
 * keeps every request body it was sent. Runs out loudly rather than looping.
 * Questions asked side by side come in any order: for those the script is a
 * function of the question.
 */
export const scriptedProvider = (
  replies:
    | readonly ProviderReply[]
    | ((request: RecordedRequest, index: number) => ProviderReply | undefined),
  options: ScriptOptions = {},
) => {
  const requests: RecordedRequest[] = []
  const waiters: { readonly count: number; readonly arrived: Deferred.Deferred<void> }[] = []
  let next = 0
  const client = HttpClient.make(
    Effect.fnUntraced(function* (request) {
      const text =
        request.body._tag === 'Uint8Array' ? new TextDecoder().decode(request.body.body) : '{}'
      requests.push({ url: request.url, body: JSON.parse(text) as Record<string, unknown> })
      const index = next
      const reply =
        typeof replies === 'function' ? replies(requests.at(-1)!, next++) : replies[next++]
      for (const waiter of waiters) {
        if (waiter.count <= requests.length) yield* Deferred.succeed(waiter.arrived, undefined)
      }
      const hold = options.hold?.(index)
      if (hold !== undefined) yield* hold
      if (reply === undefined)
        return yield* Effect.die(new Error(`script ran out at request ${next}`))
      if ('transportFailure' in reply) {
        return yield* new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            request,
            description: 'scripted transport failure',
          }),
        })
      }
      if ('status' in reply) {
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              error: reply.error ?? { code: 'scripted', message: 'scripted failure' },
            }),
            {
              status: reply.status,
              headers: { 'content-type': 'application/json', ...reply.headers },
            },
          ),
        )
      }
      if ('body' in reply) {
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify(reply.body), {
            headers: { 'content-type': 'application/json' },
          }),
        )
      }
      if (requests.at(-1)?.body['stream']) {
        const event = (choices: unknown[], usage?: unknown) =>
          'data: ' +
          JSON.stringify({
            id: 'scripted',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'scripted',
            choices,
            usage,
          }) +
          '\n\n'
        const calls = reply.calls?.map(({ name, id, params }, index) => ({
          index,
          id,
          type: 'function',
          function: { name, arguments: JSON.stringify(params) },
        }))
        const { later } = reply
        const last = calls?.at(-1)
        const held = last && later?.held ? last.function.arguments.slice(-later.held) : ''
        if (last && held) last.function.arguments = last.function.arguments.slice(0, -held.length)
        const body =
          event([
            {
              index: 0,
              delta: { role: 'assistant', content: reply.content, tool_calls: calls },
              finish_reason: null,
            },
          ]) +
          (reply.incomplete === true
            ? ''
            : event([
                {
                  index: 0,
                  delta: {},
                  finish_reason: reply.incomplete ?? (calls ? 'tool_calls' : 'stop'),
                },
              ]) +
              (reply.usage
                ? event([], {
                    prompt_tokens: reply.usage.prompt,
                    completion_tokens: reply.usage.completion,
                    total_tokens: reply.usage.prompt + reply.usage.completion,
                  })
                : '') +
              'data: [DONE]\n\n')
        const piece = event([
          {
            index: 0,
            delta: {
              content: later?.content,
              ...(last && held
                ? { tool_calls: [{ index: last.index, function: { arguments: held } }] }
                : {}),
            },
            finish_reason: null,
          },
        ])
        // after the first event of the body, which has what comes at once
        const cut = body.indexOf('\n\n') + 2
        const encoder = new TextEncoder()
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            later === undefined
              ? body
              : new ReadableStream({
                  start: async (sink) => {
                    sink.enqueue(encoder.encode(body.slice(0, cut)))
                    await Effect.runPromise(later.after)
                    sink.enqueue(encoder.encode(piece + body.slice(cut)))
                    sink.close()
                  },
                }),
            { headers: { 'content-type': 'text/event-stream' } },
          ),
        )
      }
      return HttpClientResponse.fromWeb(
        request,
        new Response(
          JSON.stringify({
            id: `scripted-${next}`,
            object: 'chat.completion',
            created: 1,
            model: String(requests.at(-1)?.body['model'] ?? 'scripted'),
            choices: [
              {
                index: 0,
                finish_reason: typeof reply.incomplete === 'string' ? reply.incomplete : 'stop',
                message: { role: 'assistant', content: reply.content },
              },
            ],
            ...(reply.usage === undefined
              ? {}
              : {
                  usage: {
                    prompt_tokens: reply.usage.prompt,
                    completion_tokens: reply.usage.completion,
                    total_tokens: reply.usage.prompt + reply.usage.completion,
                    prompt_tokens_details: { cached_tokens: reply.usage.cached ?? 0 },
                  },
                }),
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
      )
    }),
  )
  return {
    layer: Layer.succeed(HttpClient.HttpClient, client),
    requests,
    /** how many replies have been spent */
    get used() {
      return next
    },
    /** completes once this many requests have reached the provider */
    whenReceived: (count: number) =>
      Effect.gen(function* () {
        if (requests.length >= count) return
        const arrived = yield* Deferred.make<void>()
        waiters.push({ count, arrived })
        yield* Deferred.await(arrived)
      }),
  }
}

// Run the real feature gate and ledger against the scripted HTTP client.
export { config } from '../server/config.ts'
export { featureLayer } from '../server/features.ts'
export { serviceLayer } from '../server/service.ts'
