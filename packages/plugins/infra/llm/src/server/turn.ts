import { Clock, Duration, Effect, Option, Semaphore, Stream } from 'effect'
import { AiError, LanguageModel, Tool, type Prompt, type Toolkit } from 'effect/ai'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { inTransaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { LlmProviderFailed, LlmRefused, LlmResultDiscarded } from '../errors.ts'
import { strictestOf } from '../profiles.ts'
import { classify, misuse, RUN_REF, type Calls } from './calls.ts'
import { creditMicros, inForce, type LlmSettings } from './config.ts'
import {
  creditMicrosOf,
  inspectPrompt,
  reservationMicros,
  usageOf,
  type TokenUsage,
} from './cost.ts'
import type { SettledStatus } from './db.ts'
import { routeOf } from './disclosure.ts'
import { LlmFeatures } from './features.ts'
import type { Reach } from './providers.ts'

// One request of a conversation: for somebody who is there, answered as it is
// written, with the tools the model may ask for described and none of them run.

export interface TurnRequest {
  readonly as: Principal
  readonly feature: string
  readonly prompt: Prompt.Prompt
  readonly tools: readonly Tool.Any[]
  /**
   * The abilities this request is made with. What one the person allowed has
   * read is in the prompt, and decides which providers may receive it.
   */
  readonly capabilities?: readonly { code: string; allowed: boolean }[]
  readonly maxOutputTokens: number
  /**
   * The turn this request belongs to, and what all of it may come to. Without
   * an amount only what one call and an institution may spend holds it back:
   * that is for the last word of a turn that has spent what it was given.
   */
  readonly run: { readonly ref: string; readonly credits?: number }
  /** told which ledger row the call is, once there is one, for the caller's own record of it */
  readonly onCall?: (call: { readonly id: string; readonly profile: string }) => void
}

export const makeTurn =
  (deps: {
    readonly settings: LlmSettings
    readonly calls: Calls
    readonly reaches: ReadonlyMap<string, Reach>
    /** the places for calls somebody waits for */
    readonly waited: Semaphore.Semaphore
  }) =>
  (request: TurnRequest) => {
    const { settings, calls, reaches, waited } = deps
    return Stream.unwrap(
      Effect.gen(function* () {
        if (yield* inTransaction) return yield* misuse('turn inside a transaction')
        const { as, feature, prompt, tools, maxOutputTokens, run } = request
        const used = request.capabilities ?? []
        const features = yield* LlmFeatures
        const classes = features.carried(
          feature,
          used.flatMap((x) => (x.allowed ? [x.code] : [])),
        )
        if (!classes) return yield* misuse('a turn with something nobody declared')
        if (!RUN_REF.test(run.ref) || (run.credits !== undefined && !(run.credits > 0)))
          return yield* misuse('invalid run or budget')
        const now = inForce(settings, yield* Clock.currentTimeMillis)
        const profile = routeOf(now, feature, classes)
        if (typeof profile === 'string')
          return yield* Effect.fail(new LlmRefused({ reason: profile }))
        const descriptors = tools.map((t) => ({
          name: t.name,
          description: t.description ?? '',
          parameters: LanguageModel.defaultCodecTransformer(t.parametersSchema).jsonSchema,
        }))
        const size = Buffer.byteLength(JSON.stringify(descriptors)) + 128 * tools.length
        const definition = (t: (typeof descriptors)[number]) =>
          Tool.dynamic(t.name, { parameters: t.parameters, description: t.description })
        const toolkit: Toolkit.WithHandler<Record<string, ReturnType<typeof definition>>> = {
          tools: Object.fromEntries(descriptors.map((t) => [t.name, definition(t)])),
          handle: () => Effect.die(new Error('unexpected tool execution')),
        }
        const inspected = inspectPrompt(prompt, profile, size)
        if (
          !inspected.ok ||
          !Number.isSafeInteger(maxOutputTokens) ||
          maxOutputTokens < 1 ||
          maxOutputTokens > profile.maxOutputTokens
        )
          return yield* Effect.fail(new LlmRefused({ reason: 'input-rejected' }))
        const reserved = reservationMicros({
          profile,
          inputTokens: inspected.inputTokens,
          maxOutputTokens,
        })
        if (creditMicrosOf(profile, reserved) > settings.budgets.callMicros)
          return yield* Effect.fail(new LlmRefused({ reason: 'call-budget' }))
        const admitted = yield* Semaphore.takeScoped(waited, 1).pipe(
          Effect.timeoutOption(Duration.millis(settings.queueTimeoutMs)),
        )
        if (Option.isNone(admitted)) return yield* Effect.fail(new LlmRefused({ reason: 'busy' }))
        const reach = reaches.get(profile.code)!
        yield* reach.pace.note
        let done = false
        let usage: TokenUsage | undefined
        let startedAt = 0
        const finish = (
          id: string,
          status: SettledStatus,
          errorCode: string | null,
          free = false,
        ) =>
          calls
            .settle(id, status, {
              profile,
              usage,
              reserved,
              withoutUsage: free ? 'nothing' : 'reservation',
              errorCode,
              startedAt,
            })
            .pipe(
              Effect.orDie,
              Effect.tap(() =>
                Effect.sync(() => {
                  done = true
                }),
              ),
            )
        const callId = yield* Effect.acquireRelease(
          calls
            .reserve({
              tenantId: as.tenantId,
              userId: as.userId,
              unlimited: Effect.map(features.unlimited(as), (why) => why !== null),
              refusal: Effect.map(features.validate(as, feature, used, true), (valid) =>
                valid ? null : 'needs-confirmation',
              ),
              code: feature,
              dataClass: strictestOf(classes),
              profile,
              runRef: run.ref,
              runBudget: run.credits === undefined ? undefined : creditMicros(run.credits),
              reservedCostMicros: reserved,
            })
            .pipe(Effect.catchTag('QueryFailed', Effect.die)),
          (id) => (done ? Effect.void : finish(id, 'unknown', 'interrupted')),
        )
        request.onCall?.({ id: callId, profile: profile.code })
        startedAt = yield* Clock.currentTimeMillis
        const failed = new LlmProviderFailed({ callId, kind: 'unreachable' })
        // The toolkit is descriptive only. No business handler enters the gateway.
        return reach
          .chat!.streamText({
            prompt,
            toolkit,
            disableToolCallResolution: true,
            toolCallValidation: 'deferred',
          })
          .pipe(
            Stream.provideService(OpenAiLanguageModel.Config, {
              ...profile.turnExtras,
              max_output_tokens: maxOutputTokens,
            }),
            Stream.interruptWhen(
              Effect.sleep(settings.timeoutMs).pipe(Effect.andThen(Effect.fail(failed))),
            ),
            Stream.mapEffect(
              Effect.fnUntraced(function* (part) {
                if (part.type === 'finish') {
                  usage = usageOf(part.usage)
                  if (part.reason !== 'stop' && part.reason !== 'tool-calls') {
                    yield* finish(callId, 'invalid_output', 'incomplete')
                    return yield* Effect.fail(new LlmProviderFailed({ callId, kind: 'incomplete' }))
                  }
                  yield* finish(callId, 'succeeded', null)
                  if (!(yield* features.validate(as, feature, used, false)))
                    return yield* Effect.fail(new LlmResultDiscarded({ callId }))
                }
                return part
              }),
            ),
            Stream.catch((error) => {
              if (!AiError.isAiError(error)) return Stream.fail(error)
              const detail = classify(error)
              return Stream.fromEffect(
                finish(
                  callId,
                  detail.nothingGenerated ? 'failed' : 'unknown',
                  detail.code,
                  detail.nothingGenerated,
                ).pipe(
                  Effect.andThen(
                    Effect.fail(
                      new LlmProviderFailed({
                        callId,
                        kind: detail.kind,
                        ...(detail.retryAfterSeconds !== undefined && {
                          retryAfterSeconds: detail.retryAfterSeconds,
                        }),
                      }),
                    ),
                  ),
                ),
              )
            }),
          )
      }),
    )
  }
