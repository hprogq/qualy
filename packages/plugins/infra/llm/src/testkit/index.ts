import { Stream, Deferred, Effect, Layer, Schema } from 'effect'
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http'
import { Llm, type PurposeRequest, type LlmService } from '../server/service.ts'
import {
  LlmOutputInvalid,
  LlmProviderFailed,
  LlmRefused,
  type LlmFailureKind,
  type LlmRefusedReason,
} from '../errors.ts'

// Two stand-ins for a model, for two kinds of test.
//
// A provider that answers over a scripted HttpClient, for the gateway's own
// suites: everything between the service and the wire runs for real - the
// request the compat client builds, the usage it reads, the decoder that
// rejects an answer - and only the network is replaced.
//
// A gateway that replays objects, for a business plugin's suites: what it
// asked for, and what it does with an answer, a malformed answer or a
// refusal, without a ledger or a database.

/** one scripted answer from the provider */
export type ProviderReply =
  | {
      /** the assistant message content, usually JSON text */
      readonly calls?: readonly { id: string; name: string; params: unknown }[]
      readonly incomplete?: boolean
      readonly content: string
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
    }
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
 */
export const scriptedProvider = (
  replies: readonly ProviderReply[],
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
      const reply = replies[next++]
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
              headers: { 'content-type': 'application/json' },
            },
          ),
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
        const body =
          event([
            {
              index: 0,
              delta: { role: 'assistant', content: reply.content, tool_calls: calls },
              finish_reason: null,
            },
          ]) +
          (reply.incomplete
            ? ''
            : event([{ index: 0, delta: {}, finish_reason: calls ? 'tool_calls' : 'stop' }]) +
              (reply.usage
                ? event([], {
                    prompt_tokens: reply.usage.prompt,
                    completion_tokens: reply.usage.completion,
                    total_tokens: reply.usage.prompt + reply.usage.completion,
                  })
                : '') +
              'data: [DONE]\n\n')
        return HttpClientResponse.fromWeb(
          request,
          new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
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
                finish_reason: 'stop',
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

/** what the fake gateway answers a request with */
export type FakeAnswer =
  | { readonly object: unknown }
  | { readonly refused: LlmRefusedReason }
  | { readonly invalid: string }
  | { readonly failed: LlmFailureKind }

export interface FakeLlmState {
  readonly generation?: number
  readonly images?: boolean
  /** what availability says instead of ready */
  readonly state?: 'ready' | 'tenant-disabled' | 'needs-confirmation' | 'unconfigured'
  /** when a generation ended, by generation; null while it is in force */
  readonly endedAt?: (generation: number) => Date | null
}

export interface FakeLlm {
  readonly layer: Layer.Layer<Llm>
  /** every request the gateway was asked, in order */
  readonly requests: PurposeRequest<unknown, Record<string, unknown>, unknown>[]
  /** moves the fake switch: turned off, on again under a new generation */
  readonly set: (next: FakeLlmState) => void
}

/**
 * A gateway that answers from a function of the request.
 *
 * An object answer goes through the caller's own schema, so a test that
 * scripts something the schema rejects sees the same invalid-output failure
 * a real model's answer would produce.
 */
export const fakeLlm = (
  answer: (
    request: PurposeRequest<unknown, Record<string, unknown>, unknown>,
    index: number,
  ) => FakeAnswer,
  initial: FakeLlmState = {},
): FakeLlm => {
  const requests: FakeLlm['requests'] = []
  let options = initial
  const service: LlmService = {
    streamTurn: () => Stream.die(new Error('Use scriptedProvider for stream tests')),
    generateObject: () => Effect.die(new Error('Use scriptedProvider for a background ability')),
    generateForPurpose: (request) =>
      Effect.gen(function* () {
        const index = requests.length
        requests.push(request)
        const callId = `fake-call-${index + 1}`
        const scripted = answer(request, index)
        // a switch that moved since the caller's work began, as the gateway refuses it
        if (options.state !== undefined && options.state !== 'ready') {
          return yield* Effect.fail(
            new LlmRefused({
              reason: options.state === 'unconfigured' ? 'unconfigured' : 'tenant-disabled',
            }),
          )
        }
        if (request.generation !== (options.generation ?? 1)) {
          return yield* Effect.fail(new LlmRefused({ reason: 'superseded' }))
        }
        if ('refused' in scripted)
          return yield* Effect.fail(new LlmRefused({ reason: scripted.refused }))
        if ('failed' in scripted)
          return yield* Effect.fail(new LlmProviderFailed({ callId, kind: scripted.failed }))
        if ('invalid' in scripted)
          return yield* Effect.fail(new LlmOutputInvalid({ callId, issue: scripted.invalid }))
        const value = yield* Schema.decodeUnknownEffect(request.schema)(scripted.object).pipe(
          Effect.mapError((error) => new LlmOutputInvalid({ callId, issue: error.message })),
        )
        return {
          value,
          callId,
          profile: 'fake/model',
          generation: options.generation ?? 1,
          usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 },
          costMicros: 0n,
        }
      }),
    availability: () =>
      Effect.succeed(
        options.state === undefined || options.state === 'ready'
          ? {
              state: 'ready' as const,
              profile: 'fake/model',
              generation: options.generation ?? 1,
              images: options.images ?? true,
              maxOutputTokens: 16_384,
            }
          : { state: options.state },
      ),
    generationEndedAt: (input) => Effect.succeed(options.endedAt?.(input.generation) ?? null),
  }
  return {
    layer: Layer.succeed(Llm, service),
    requests,
    set: (next) => {
      options = { ...options, ...next }
    },
  }
}

// Run the real feature gate and ledger against the scripted HTTP client.
export { featureLayer } from '../server/features.ts'
export { serviceLayer } from '../server/service.ts'
