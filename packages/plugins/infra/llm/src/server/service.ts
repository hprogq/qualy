import {
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Schedule,
  Schema,
  Semaphore,
} from 'effect'
import { AiError, LanguageModel, Prompt, Response, Telemetry } from 'effect/ai'
import { HttpClient } from 'effect/http'
import * as OpenAiClient from '@effect/ai-openai-compat/OpenAiClient'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { LlmOutputInvalid, LlmProviderFailed, LlmRefused, type LlmFailureKind } from '../errors.ts'
import { PROFILES, permits, type DataClass, type ModelProfile } from '../profiles.ts'
import { LlmConfig, type LlmSettings } from './config.ts'
import {
  carriesFiles,
  costMicros,
  estimateInputTokens,
  reservationMicros,
  usageOf,
  type TokenUsage,
} from './cost.ts'
import {
  insertReservation,
  lockTenantSpending,
  runSpent,
  settleCall,
  tenantSpentSince,
  tenantSwitch,
  writeOffAbandoned,
  type SettledStatus,
} from './db.ts'

// The one way a business plugin reaches a model.
//
// Every call goes through the same four gates before anything leaves the
// process - is the tenant using models, is there a model this deployment may
// use for the purpose, may that model receive this kind of data here, and is
// there budget - and every call is written down before it is made, so one
// that never comes back is still accounted for.
//
// It generates objects and nothing else. A caller asks for a value of a
// schema and gets a decoded value or a reason; free text, tool loops and
// streaming are not offered, because nothing in the product needs them and
// each would be a way for model output to reach a screen unchecked.

export interface GenerateObjectRequest<A, I extends Record<string, unknown>, R> {
  readonly tenantId: string
  /** what the call is for, as the caller names it: `assessment-assist.item-proposal` */
  readonly purpose: string
  /** what kind of data the prompt carries, declared by the caller who knows */
  readonly dataClass: DataClass
  readonly schema: Schema.Codec<A, I, R>
  readonly objectName: string
  readonly prompt: Prompt.RawInput
  /** the longest answer this call needs; also what its budget is reserved against */
  readonly maxOutputTokens: number
  /** the caller's unit of work, when several calls share one allowance */
  readonly run?: { readonly ref: string; readonly budgetMicros: bigint } | undefined
}

export interface GenerateObjectResult<A> {
  readonly value: A
  readonly callId: string
  readonly profile: string
  /** the tenant switch generation the call was allowed under */
  readonly generation: number
  readonly usage: TokenUsage | undefined
  readonly costMicros: bigint
}

/** whether a purpose can be served for a tenant right now, without making a call */
export type Availability =
  | {
      readonly state: 'ready'
      readonly profile: string
      readonly generation: number
      readonly images: boolean
    }
  | { readonly state: 'tenant-disabled' }
  | { readonly state: 'unconfigured' }

export interface LlmService {
  readonly generateObject: <A, I extends Record<string, unknown>, R>(
    request: GenerateObjectRequest<A, I, R>,
  ) => Effect.Effect<
    GenerateObjectResult<A>,
    LlmRefused | LlmOutputInvalid | LlmProviderFailed,
    Orm | R
  >
  readonly availability: (input: {
    readonly tenantId: string
    readonly purpose: string
    readonly dataClass: DataClass
  }) => Effect.Effect<Availability, never, Orm>
}

export class Llm extends Context.Service<Llm, LlmService>()('@qualy/plugin-llm/Llm') {}

/** how a failed call is filed: what it is charged, and what the caller is told */
interface Classified {
  readonly kind: LlmFailureKind
  /** true when the provider may have generated, and billed, before it failed */
  readonly maybeBilled: boolean
  readonly code: string
}

const classify = (error: AiError.AiError): Classified => {
  const reason = error.reason
  switch (reason._tag) {
    case 'RateLimitError':
      return { kind: 'rate-limited', maybeBilled: false, code: 'rate_limited' }
    case 'InternalProviderError':
      return { kind: 'provider-error', maybeBilled: false, code: 'provider_error' }
    case 'AuthenticationError':
    case 'QuotaExhaustedError':
    case 'ContentPolicyError':
    case 'InvalidRequestError':
    case 'UnsupportedSchemaError':
      return { kind: 'rejected', maybeBilled: false, code: reason._tag }
    case 'NetworkError':
      return reason.reason === 'TransportError'
        ? { kind: 'unreachable', maybeBilled: true, code: 'transport' }
        : { kind: 'rejected', maybeBilled: false, code: reason.reason }
    default:
      // an answer that came back and could not be read, or something the
      // module could not name: the provider may have done the work
      return { kind: 'unreachable', maybeBilled: true, code: reason._tag }
  }
}

/** what the schema decoder said, without the answer it was saying it about */
const issueOf = (error: AiError.AiError): string => {
  const reason = error.reason
  const description =
    reason._tag === 'StructuredOutputError' || reason._tag === 'InvalidOutputError'
      ? reason.description
      : reason._tag
  return description.length > 2000 ? `${description.slice(0, 2000)}…` : description
}

const outputInvalid = (error: AiError.AiError) =>
  error.reason._tag === 'StructuredOutputError' || error.reason._tag === 'InvalidOutputError'

/** how a model is reached: one language model per profile whose provider is configured */
const buildModels = (settings: LlmSettings) =>
  Effect.gen(function* () {
    const models = new Map<string, LanguageModel.LanguageModel>()
    for (const profile of PROFILES) {
      const access = settings.providers.get(profile.provider)
      if (access === undefined || 'refusal' in access) continue
      const client = yield* OpenAiClient.make({ apiKey: access.apiKey, apiUrl: access.apiUrl })
      const model = yield* OpenAiLanguageModel.make({
        model: profile.model,
        config: { ...profile.requestExtras },
      }).pipe(Effect.provideService(OpenAiClient.OpenAiClient, client))
      models.set(profile.code, model)
    }
    return models
  })

export const make = Effect.fn('Llm.make')(function* () {
  const settings = yield* LlmConfig
  const models = yield* buildModels(settings)
  const lanes = yield* Semaphore.make(settings.concurrency)

  /** the model a purpose is answered by here, if any may be used */
  const route = (
    purpose: string,
    dataClass: DataClass,
  ): ModelProfile | 'unconfigured' | 'not-permitted' => {
    const profile = settings.purposeProfiles.get(purpose) ?? settings.defaultProfile
    if (!models.has(profile.code)) return 'unconfigured'
    if (
      settings.environment === 'production' &&
      (profile.developmentOnly || profile.terms === null)
    ) {
      return 'unconfigured'
    }
    if (!permits(profile, settings.environment, dataClass)) return 'not-permitted'
    return profile
  }

  const enabledGeneration = (tenantId: string) =>
    Effect.map(tenantSwitch(tenantId), (row) =>
      row?.enabled === true ? row.generation : undefined,
    )

  const availability: LlmService['availability'] = (input) =>
    Effect.gen(function* () {
      const generation = yield* enabledGeneration(input.tenantId)
      if (generation === undefined) return { state: 'tenant-disabled' as const }
      const routed = route(input.purpose, input.dataClass)
      if (typeof routed === 'string') return { state: 'unconfigured' as const }
      return { state: 'ready' as const, profile: routed.code, generation, images: routed.images }
    }).pipe(Effect.orDie)

  const reserve = (input: {
    tenantId: string
    purpose: string
    dataClass: DataClass
    profile: ModelProfile
    runRef: string | null
    runBudget: bigint | undefined
    reservedCostMicros: bigint
  }) =>
    transaction(
      Effect.gen(function* () {
        yield* lockTenantSpending(input.tenantId)
        const now = yield* Clock.currentTimeMillis
        const since = new Date(now - settings.budgets.tenantWindowDays * 86_400_000)
        const spent = yield* tenantSpentSince({ tenantId: input.tenantId, since })
        if (spent + input.reservedCostMicros > settings.budgets.tenantMicros) {
          return yield* Effect.fail(new LlmRefused({ reason: 'tenant-budget' }))
        }
        if (input.runRef !== null && input.runBudget !== undefined) {
          const used = yield* runSpent({ tenantId: input.tenantId, runRef: input.runRef })
          if (used + input.reservedCostMicros > input.runBudget) {
            return yield* Effect.fail(new LlmRefused({ reason: 'run-budget' }))
          }
        }
        return yield* insertReservation({
          tenantId: input.tenantId,
          purpose: input.purpose,
          dataClass: input.dataClass,
          profile: input.profile.code,
          runRef: input.runRef,
          reservedCostMicros: input.reservedCostMicros,
          createdAt: new Date(now),
        })
      }),
    )

  const settle = (
    callId: string,
    status: SettledStatus,
    fields: {
      profile: ModelProfile
      usage: TokenUsage | undefined
      reserved: bigint
      errorCode: string | null
      startedAt: number
    },
  ) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      // without the provider's count, whatever it may have generated is
      // charged at the reservation; only a call that provably produced
      // nothing is free
      const cost =
        fields.usage !== undefined
          ? costMicros(fields.profile, fields.usage)
          : status === 'failed'
            ? 0n
            : fields.reserved
      yield* settleCall(callId, {
        status,
        costMicros: cost,
        usage: fields.usage,
        errorCode: fields.errorCode,
        latencyMs: Math.max(0, now - fields.startedAt),
        settledAt: new Date(now),
      })
      return cost
    })

  const generateObject: LlmService['generateObject'] = (request) =>
    Effect.gen(function* () {
      const generation = yield* enabledGeneration(request.tenantId).pipe(Effect.orDie)
      if (generation === undefined)
        return yield* Effect.fail(new LlmRefused({ reason: 'tenant-disabled' }))
      const routed = route(request.purpose, request.dataClass)
      if (typeof routed === 'string') return yield* Effect.fail(new LlmRefused({ reason: routed }))
      const profile = routed
      const prompt = Prompt.make(request.prompt)
      if (carriesFiles(prompt) && !profile.images) {
        return yield* Effect.fail(new LlmRefused({ reason: 'not-permitted' }))
      }
      const maxOutputTokens = Math.min(request.maxOutputTokens, profile.maxOutputTokens)
      const reserved = reservationMicros({
        profile,
        inputTokens: estimateInputTokens(prompt, profile, 4000),
        maxOutputTokens,
      })
      if (reserved > settings.budgets.callMicros) {
        return yield* Effect.fail(new LlmRefused({ reason: 'call-budget' }))
      }
      const callId = yield* reserve({
        tenantId: request.tenantId,
        purpose: request.purpose,
        dataClass: request.dataClass,
        profile,
        runRef: request.run?.ref ?? null,
        runBudget: request.run?.budgetMicros,
        reservedCostMicros: reserved,
      }).pipe(Effect.catchTag('QueryFailed', Effect.die))

      // The provider's usage, caught on its way past the decoder: the span
      // transformer sees every response part before the object is decoded, so
      // an answer that fails the schema still tells us what it cost.
      let finish: Response.Usage | undefined
      const capture: Telemetry.SpanTransformer = ({ response }) => {
        for (const part of response) if (part.type === 'finish') finish = part.usage
      }
      const model = models.get(profile.code)!
      const startedAt = yield* Clock.currentTimeMillis

      const outcome = yield* LanguageModel.generateObject({
        prompt,
        schema: request.schema as never,
        objectName: request.objectName,
      }).pipe(
        OpenAiLanguageModel.withConfigOverride({ max_output_tokens: maxOutputTokens }),
        Effect.provideService(LanguageModel.LanguageModel, model),
        Effect.provideService(Telemetry.CurrentSpanTransformer, capture),
        Effect.timeoutOrElse({
          duration: Duration.millis(settings.timeoutMs),
          orElse: () => Effect.succeed('timed-out' as const),
        }),
        lanes.withPermits(1),
        Effect.exit,
        // A caller that gives up aborts the request, and the call is written
        // off as unknown: the provider may have finished and billed before
        // the abort reached it.
        Effect.onInterrupt(() =>
          settle(callId, 'unknown', {
            profile,
            usage: undefined,
            reserved,
            startedAt,
            errorCode: 'interrupted',
          }).pipe(Effect.ignore),
        ),
      )

      const usage = usageOf(finish)
      const fields = { profile, usage, reserved, startedAt }
      if (Exit.isSuccess(outcome)) {
        if (outcome.value === 'timed-out') {
          yield* settle(callId, 'unknown', {
            ...fields,
            usage: undefined,
            errorCode: 'timeout',
          }).pipe(Effect.orDie)
          return yield* Effect.fail(new LlmProviderFailed({ callId, kind: 'unreachable' }))
        }
        const cost = yield* settle(callId, 'succeeded', { ...fields, errorCode: null }).pipe(
          Effect.orDie,
        )
        return {
          value: (outcome.value as { value: unknown }).value as never,
          callId,
          profile: profile.code,
          generation,
          usage,
          costMicros: cost,
        }
      }
      const failure = Option.getOrUndefined(Exit.findErrorOption(outcome))
      if (failure === undefined || !AiError.isAiError(failure)) {
        yield* settle(callId, 'unknown', { ...fields, errorCode: 'defect' }).pipe(Effect.orDie)
        return yield* Effect.die(Cause.squash(outcome.cause))
      }
      if (outputInvalid(failure)) {
        yield* settle(callId, 'invalid_output', { ...fields, errorCode: failure.reason._tag }).pipe(
          Effect.orDie,
        )
        return yield* Effect.fail(new LlmOutputInvalid({ callId, issue: issueOf(failure) }))
      }
      const classified = classify(failure)
      yield* settle(callId, classified.maybeBilled ? 'unknown' : 'failed', {
        ...fields,
        errorCode: classified.code,
      }).pipe(Effect.orDie)
      return yield* Effect.fail(new LlmProviderFailed({ callId, kind: classified.kind }))
    })

  return Llm.of({ generateObject, availability })
})

/**
 * Writes off calls left reserved by a process that stopped mid-call.
 *
 * Long after any call could still be in flight - twice the timeout - so a
 * slow answer is never written off while it is still on its way.
 */
export const sweepAbandoned = Effect.fn('Llm.sweepAbandoned')(function* () {
  const settings = yield* LlmConfig
  const now = yield* Clock.currentTimeMillis
  return yield* writeOffAbandoned({
    reservedBefore: new Date(now - 2 * settings.timeoutMs),
    now: new Date(now),
  })
})

export const serviceLayer: Layer.Layer<Llm, never, LlmConfig | HttpClient.HttpClient> =
  Layer.effect(Llm, make())

/** the sweep, every ten minutes while the server runs */
export const sweepLayer: Layer.Layer<never, never, LlmConfig | Orm> = Layer.effectDiscard(
  sweepAbandoned().pipe(
    Effect.tap((count) =>
      count > 0 ? Effect.logInfo(`wrote off ${count} abandoned model calls`) : Effect.void,
    ),
    Effect.catchCause((cause) => Effect.logWarning('model call sweep failed', cause)),
    Effect.repeat(Schedule.spaced(Duration.minutes(10))),
    Effect.forkScoped,
  ),
)
