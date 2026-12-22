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
  Stream,
} from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { LlmFeatures } from './features.ts'
import { Tool, type Toolkit, AiError, LanguageModel, Prompt, Response, Telemetry } from 'effect/ai'
import { HttpClient } from 'effect/http'
import * as OpenAiClient from '@effect/ai-openai-compat/OpenAiClient'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { inTransaction, transaction, type Orm } from '@qualy/plugin-database/server'
import {
  type LlmError,
  LlmOutputInvalid,
  LlmProviderFailed,
  LlmRefused,
  LlmResultDiscarded,
  type LlmFailureKind,
} from '../errors.ts'
import { PROFILES, strictestOf, type DataClass, type ModelProfile } from '../profiles.ts'
import { LlmPurposeCatalog } from '../plugin.ts'
import { discloseFor, routeOf } from './disclosure.ts'
import { LlmConfig, type LlmSettings } from './config.ts'
import {
  costMicros,
  inspectPrompt,
  reservationMicros,
  schemaBytes,
  usageOf,
  type TokenUsage,
} from './cost.ts'
import {
  chargedFor,
  generationEnd,
  switchChangedAt,
  insertReservation,
  lockTenantSpending,
  purgeExpiredCalls,
  runSpent,
  settleCall,
  tenantSpentSince,
  tenantSwitch,
  writeOffAbandoned,
  type SettledStatus,
} from './db.ts'

// The one way a business plugin reaches a model.
//
// Every call goes through the same gates before anything leaves the process -
// is the tenant using models under the setting the caller's work started
// with, is there a model this deployment may use for the purpose, may that
// model receive this kind of data here, and is there budget - and every call
// is written down before it is made, so one that never comes back is still
// accounted for.
//
// The order is the point. A call first waits for a place among the calls
// this process lets run at once, and only then reads the switch and reserves
// its budget, in one short transaction, and sends at once. So a call that
// queued while the tenant turned models off finds out before it sends, and a
// reservation is never older than the request it pays for. Nothing is held
// open while the model works: the reservation commits before the request
// leaves, and the settlement is its own statement afterwards.
//
// Object callers retain the original switch. Tool turns are admitted per feature.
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
  readonly run: { ref: string; budgetMicros: bigint }
  /** told which ledger row the call is, once there is one, for the caller's own record of it */
  readonly onCall?: (call: { readonly id: string; readonly profile: string }) => void
}

export interface GenerateObjectRequest<A, I extends Record<string, unknown>, R> {
  readonly tenantId: string
  /** what the call is for, as a dotted code the caller owns: `assessment-assist.item-proposal` */
  readonly purpose: string
  /** what kind of data the prompt carries, declared by the caller who knows */
  readonly dataClass: DataClass
  /**
   * The tenant switch generation the caller's work was started under, as
   * `availability` reported it. A call made under any other is refused, so
   * work queued before the tenant turned models off and on again does not
   * carry on as if nothing happened.
   */
  readonly generation: number
  readonly schema: Schema.Codec<A, I, R>
  readonly objectName: string
  readonly prompt: Prompt.RawInput
  /** the longest answer this call needs, within the model's own limit; also what its budget is reserved against */
  readonly maxOutputTokens: number
  /**
   * The caller's unit of work, when several calls share one allowance. The
   * ref is an internal reference, `kind:uuid` or `kind:uuid:uuid`, never
   * anything a person wrote.
   */
  readonly run?: { readonly ref: string; readonly budgetMicros: bigint } | undefined
}

export interface GenerateObjectResult<A> {
  readonly value: A
  readonly callId: string
  readonly profile: string
  /** the tenant switch generation the call was allowed under */
  readonly generation: number
  readonly usage: TokenUsage | undefined
  /** what the ledger charges the call */
  readonly costMicros: bigint
}

/** whether a purpose can be served for a tenant right now, without making a call */
export type Availability =
  | {
      readonly state: 'ready'
      readonly profile: string
      readonly generation: number
      readonly images: boolean
      /** the most a call to the routed model may ask it to write */
      readonly maxOutputTokens: number
    }
  | { readonly state: 'tenant-disabled' }
  /** on, but under a notice that no longer describes what this deployment would send */
  | { readonly state: 'needs-confirmation' }
  | { readonly state: 'unconfigured' }

export interface LlmService {
  readonly streamTurn: (
    request: TurnRequest,
  ) => Stream.Stream<
    Response.StreamPart<Record<string, Tool.Any>, 'deferred'>,
    LlmError,
    Orm | LlmFeatures
  >
  readonly generateObject: <A, I extends Record<string, unknown>, R>(
    request: GenerateObjectRequest<A, I, R>,
  ) => Effect.Effect<
    GenerateObjectResult<A>,
    LlmRefused | LlmOutputInvalid | LlmProviderFailed | LlmResultDiscarded,
    Orm | R
  >
  readonly availability: (input: {
    readonly tenantId: string
    readonly purpose: string
    readonly dataClass: DataClass
  }) => Effect.Effect<Availability, never, Orm>
  /**
   * When the tenant's switch left a generation: turned off, or confirmed
   * anew. Null while that generation is still the one in force. For the
   * plugins whose generated content must go within a set time of models
   * being turned off.
   */
  readonly generationEndedAt: (input: {
    readonly tenantId: string
    readonly generation: number
  }) => Effect.Effect<Date | null, never, Orm>
}

export class Llm extends Context.Service<Llm, LlmService>()('@qualy/plugin-llm/Llm') {}

/** a purpose as the ledger may hold it: a dotted code, never words somebody typed */
export const PURPOSE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/
/** a run reference: a kind, the id of the work the caller minted, and of a part of it */
export const RUN_REF =
  /^[a-z][a-z0-9-]{0,30}(?::[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){1,2}$/

/** how a failed call is filed: what it is charged, and what the caller is told */
interface Classified {
  readonly kind: LlmFailureKind
  /**
   * Whether the provider provably produced nothing. Only then is a call
   * without usage free; anything that cannot show it generated nothing is
   * filed as unknown and charged at its reservation.
   */
  readonly nothingGenerated: boolean
  readonly code: string
}

const classify = (error: AiError.AiError): Classified => {
  const reason = error.reason
  switch (reason._tag) {
    case 'RateLimitError':
      return { kind: 'rate-limited', nothingGenerated: true, code: 'rate_limited' }
    case 'AuthenticationError':
    case 'QuotaExhaustedError':
    case 'InvalidRequestError':
    case 'UnsupportedSchemaError':
      return { kind: 'rejected', nothingGenerated: true, code: reason._tag }
    case 'NetworkError':
      // a request that could not be encoded or addressed never left
      return reason.reason === 'TransportError'
        ? { kind: 'unreachable', nothingGenerated: false, code: 'transport' }
        : { kind: 'rejected', nothingGenerated: true, code: reason.reason }
    case 'InternalProviderError':
      // a 5xx says the provider failed, not when: a gateway timeout in front
      // of a model that finished is a 504 too
      return { kind: 'provider-error', nothingGenerated: false, code: 'provider_error' }
    default:
      // a policy refusal that may have come after generating, an answer that
      // came back and could not be read, or something the module could not
      // name: the provider may have done the work
      return { kind: 'unreachable', nothingGenerated: false, code: reason._tag }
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

// The decoder reports both malformed JSON and a rejected field with the
// same tag. Retain only the category, never the text or a parser message.
const outputCode = (error: AiError.AiError) => {
  const reason = error.reason
  if (reason._tag !== 'StructuredOutputError') return reason._tag
  if (!reason.responseText.trim()) return 'output-empty'
  try {
    JSON.parse(reason.responseText)
    return 'output-schema-mismatch'
  } catch {
    return 'output-malformed-json'
  }
}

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

/** a caller's mistake, not a refusal: it says so loudly instead of being handled */
const misuse = (message: string) => Effect.die(new Error(`Llm: ${message}`))

export const make = Effect.fn('Llm.make')(function* () {
  const settings = yield* LlmConfig
  const models = yield* buildModels(settings)
  const lanes = yield* Semaphore.make(settings.concurrency)

  const catalog = yield* LlmPurposeCatalog
  const purposes = new Map(catalog.map((purpose) => [purpose.code, purpose]))
  // what this deployment discloses is fixed for the life of the process:
  // configuration and the assembly do not change under a running server
  const { scopeDigest } = discloseFor(settings, catalog)
  const route = (purpose: string, ...classes: readonly DataClass[]) =>
    routeOf(settings, purpose, ...classes)

  /** the generation calls may be made under now: enabled, under what this deployment discloses */
  const enabledGeneration = (tenantId: string) =>
    Effect.map(tenantSwitch(tenantId), (row) =>
      row?.enabled === true && row.scopeDigest === scopeDigest ? row.generation : undefined,
    )

  const availability: LlmService['availability'] = (input) =>
    Effect.gen(function* () {
      const row = yield* tenantSwitch(input.tenantId)
      if (row?.enabled !== true) return { state: 'tenant-disabled' as const }
      if (row.scopeDigest !== scopeDigest) return { state: 'needs-confirmation' as const }
      const declared = purposes.get(input.purpose)
      if (declared === undefined || declared.dataClass !== input.dataClass) {
        return { state: 'unconfigured' as const }
      }
      const routed = route(input.purpose, input.dataClass)
      if (typeof routed === 'string') return { state: 'unconfigured' as const }
      return {
        state: 'ready' as const,
        profile: routed.code,
        generation: row.generation,
        images: routed.images,
        maxOutputTokens: routed.maxOutputTokens,
      }
    }).pipe(Effect.orDie)

  /**
   * Checks the switch and the budgets and puts the call on record, in one
   * short transaction under the tenant's spending lock.
   */
  const reserve = (input: {
    tenantId: string
    admission: { generation: number } | { check: Effect.Effect<boolean> }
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
        if ('check' in input.admission) {
          if (!(yield* input.admission.check))
            return yield* Effect.fail(new LlmRefused({ reason: 'needs-confirmation' }))
        } else {
          const current = yield* tenantSwitch(input.tenantId, { share: true })
          if (current?.enabled !== true) {
            return yield* Effect.fail(new LlmRefused({ reason: 'tenant-disabled' }))
          }
          if (current.generation !== input.admission.generation) {
            return yield* Effect.fail(new LlmRefused({ reason: 'superseded' }))
          }
          // what the tenant confirmed is no longer what this deployment would
          // send under: a provider, a purpose or the operator changed
          if (current.scopeDigest !== scopeDigest) {
            return yield* Effect.fail(new LlmRefused({ reason: 'needs-confirmation' }))
          }
        }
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
      /** what a call without the provider's count is charged: nothing, or the reservation */
      withoutUsage: 'nothing' | 'reservation'
      errorCode: string | null
      startedAt: number
    },
  ) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const cost =
        fields.usage !== undefined
          ? costMicros(fields.profile, fields.usage)
          : fields.withoutUsage === 'nothing'
            ? 0n
            : fields.reserved
      const recorded = yield* settleCall(callId, {
        status,
        costMicros: cost,
        usage: fields.usage,
        errorCode: fields.errorCode,
        latencyMs: Math.max(0, now - fields.startedAt),
        settledAt: new Date(now),
      })
      if (recorded === undefined) {
        // settled by somebody else already: what the ledger says stands,
        // and is what the caller is told it cost
        const row = yield* chargedFor(callId)
        yield* Effect.logWarning('model call was already settled', {
          callId,
          status: row?.status,
        })
        if (row === undefined) return yield* Effect.die(new Error(`model call ${callId} vanished`))
        return row.costMicros
      }
      if (recorded > fields.reserved) {
        // the admission figure was an estimate for part of this request;
        // the call is charged what it cost and somebody gets to see it
        yield* Effect.logWarning('model call cost more than it reserved', {
          callId,
          profile: fields.profile.code,
          reservedMicros: String(fields.reserved),
          costMicros: String(recorded),
        })
      }
      return recorded
    })

  const generateObject: LlmService['generateObject'] = (request) =>
    Effect.gen(function* () {
      // A call made inside a business transaction would put its ledger row
      // on that transaction's connection, and a later failure there would
      // roll back the record of a request that was really sent.
      if (yield* inTransaction) {
        return yield* misuse('called inside a database transaction; call the model outside it')
      }
      if (!PURPOSE.test(request.purpose) || request.purpose.length > 63) {
        return yield* misuse(`purpose ${JSON.stringify(request.purpose)} is not a dotted code`)
      }
      if (request.run !== undefined && !RUN_REF.test(request.run.ref)) {
        return yield* misuse('run ref is not kind:uuid')
      }
      const declared = purposes.get(request.purpose)
      if (declared === undefined) {
        return yield* misuse(`purpose ${request.purpose} is not declared by any plugin`)
      }
      if (declared.dataClass !== request.dataClass) {
        return yield* misuse(
          `purpose ${request.purpose} is declared for ${declared.dataClass} data, not ${request.dataClass}`,
        )
      }
      const routed = route(request.purpose, request.dataClass)
      if (typeof routed === 'string') return yield* Effect.fail(new LlmRefused({ reason: routed }))
      const profile = routed
      if (
        !Number.isInteger(request.maxOutputTokens) ||
        request.maxOutputTokens < 1 ||
        request.maxOutputTokens > profile.maxOutputTokens
      ) {
        return yield* misuse(
          `maxOutputTokens ${request.maxOutputTokens} is outside 1..${profile.maxOutputTokens} for ${profile.code}`,
        )
      }
      const prompt = Prompt.make(request.prompt)
      const inspected = inspectPrompt(prompt, profile, schemaBytes(request.schema))
      if (!inspected.ok) {
        return yield* Effect.fail(
          new LlmRefused({
            reason:
              inspected.reason === 'images-not-supported' ? 'not-permitted' : 'input-rejected',
          }),
        )
      }
      const maxOutputTokens = request.maxOutputTokens
      const reserved = reservationMicros({
        profile,
        inputTokens: inspected.inputTokens,
        maxOutputTokens,
      })
      if (reserved > settings.budgets.callMicros) {
        return yield* Effect.fail(new LlmRefused({ reason: 'call-budget' }))
      }

      return yield* Effect.scoped(
        Effect.gen(function* () {
          const admitted = yield* Semaphore.takeScoped(lanes, 1).pipe(
            Effect.timeoutOption(Duration.millis(settings.queueTimeoutMs)),
          )
          if (Option.isNone(admitted)) return yield* Effect.fail(new LlmRefused({ reason: 'busy' }))

          const callId = yield* reserve({
            tenantId: request.tenantId,
            admission: { generation: request.generation },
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
            Effect.exit,
            // A caller that gives up aborts the request, and the call is written
            // off as unknown: the provider may have finished and billed before
            // the abort reached it.
            Effect.onInterrupt(() =>
              settle(callId, 'unknown', {
                profile,
                usage: usageOf(finish),
                reserved,
                withoutUsage: 'reservation',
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
                withoutUsage: 'reservation',
                errorCode: 'timeout',
              }).pipe(Effect.orDie)
              return yield* Effect.fail(new LlmProviderFailed({ callId, kind: 'unreachable' }))
            }
            const cost = yield* settle(callId, 'succeeded', {
              ...fields,
              withoutUsage: 'reservation',
              errorCode: null,
            }).pipe(Effect.orDie)
            // an answer that arrives after the switch moved belongs to a
            // setting no longer in force: on record, and not handed over
            const now = yield* enabledGeneration(request.tenantId).pipe(Effect.orDie)
            if (now !== request.generation) {
              return yield* Effect.fail(new LlmResultDiscarded({ callId }))
            }
            return {
              value: (outcome.value as { value: unknown }).value as never,
              callId,
              profile: profile.code,
              generation: request.generation,
              usage,
              costMicros: cost,
            }
          }
          const failure = Option.getOrUndefined(Exit.findErrorOption(outcome))
          if (failure === undefined || !AiError.isAiError(failure)) {
            yield* settle(callId, 'unknown', {
              ...fields,
              withoutUsage: 'reservation',
              errorCode: 'defect',
            }).pipe(Effect.orDie)
            return yield* Effect.die(Cause.squash(outcome.cause))
          }
          if (outputInvalid(failure)) {
            yield* settle(callId, 'invalid_output', {
              ...fields,
              withoutUsage: 'reservation',
              errorCode: outputCode(failure),
            }).pipe(Effect.orDie)
            return yield* Effect.fail(new LlmOutputInvalid({ callId, issue: issueOf(failure) }))
          }
          const classified = classify(failure)
          yield* settle(callId, classified.nothingGenerated ? 'failed' : 'unknown', {
            ...fields,
            withoutUsage: classified.nothingGenerated ? 'nothing' : 'reservation',
            errorCode: classified.code,
          }).pipe(Effect.orDie)
          return yield* Effect.fail(new LlmProviderFailed({ callId, kind: classified.kind }))
        }),
      )
    })

  const generationEndedAt: LlmService['generationEndedAt'] = (input) =>
    Effect.gen(function* () {
      const row = yield* tenantSwitch(input.tenantId)
      if (row === undefined) return null
      if (row.generation === input.generation && row.enabled) return null
      return (yield* generationEnd(input)) ?? (yield* switchChangedAt(input.tenantId))
    }).pipe(Effect.orDie)

  const streamTurn: LlmService['streamTurn'] = (request) =>
    Stream.unwrap(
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
        if (!RUN_REF.test(run.ref) || run.budgetMicros <= 0n)
          return yield* misuse('invalid run or budget')
        const profile = route(feature, ...classes)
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
        if (reserved > settings.budgets.callMicros)
          return yield* Effect.fail(new LlmRefused({ reason: 'call-budget' }))
        const admitted = yield* Semaphore.takeScoped(lanes, 1).pipe(
          Effect.timeoutOption(Duration.millis(settings.queueTimeoutMs)),
        )
        if (Option.isNone(admitted)) return yield* Effect.fail(new LlmRefused({ reason: 'busy' }))
        let done = false
        let usage: TokenUsage | undefined
        let startedAt = 0
        const finish = (
          id: string,
          status: SettledStatus,
          errorCode: string | null,
          free = false,
        ) =>
          settle(id, status, {
            profile,
            usage,
            reserved,
            withoutUsage: free ? 'nothing' : 'reservation',
            errorCode,
            startedAt,
          }).pipe(
            Effect.orDie,
            Effect.tap(() =>
              Effect.sync(() => {
                done = true
              }),
            ),
          )
        const callId = yield* Effect.acquireRelease(
          reserve({
            tenantId: as.tenantId,
            admission: { check: features.validate(as, feature, used, true) },
            purpose: feature,
            dataClass: strictestOf(classes),
            profile,
            runRef: run.ref,
            runBudget: run.budgetMicros,
            reservedCostMicros: reserved,
          }).pipe(Effect.catchTag('QueryFailed', Effect.die)),
          (id) => (done ? Effect.void : finish(id, 'unknown', 'interrupted')),
        )
        request.onCall?.({ id: callId, profile: profile.code })
        startedAt = yield* Clock.currentTimeMillis
        const failed = new LlmProviderFailed({ callId, kind: 'unreachable' })
        // The toolkit is descriptive only. No business handler enters the gateway.
        return models
          .get(profile.code)!
          .streamText({
            prompt,
            toolkit,
            disableToolCallResolution: true,
            toolCallValidation: 'deferred',
          })
          .pipe(
            Stream.provideService(OpenAiLanguageModel.Config, {
              max_output_tokens: maxOutputTokens,
            }),
            Stream.interruptWhen(
              Effect.sleep(settings.timeoutMs).pipe(Effect.andThen(Effect.fail(failed))),
            ),
            Stream.mapEffect(
              Effect.fnUntraced(function* (part) {
                if (part.type === 'finish') {
                  usage = usageOf(part.usage)
                  if (part.reason !== 'stop' && part.reason !== 'tool-calls')
                    return yield* Effect.fail(failed)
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
                  Effect.andThen(Effect.fail(new LlmProviderFailed({ callId, kind: detail.kind }))),
                ),
              )
            }),
          )
      }),
    )
  return Llm.of({ streamTurn, generateObject, availability, generationEndedAt })
})

/**
 * Writes off calls left reserved by a process that stopped mid-call.
 *
 * A reservation is made only once a call holds its place and is about to
 * send, so its age is the age of the request. Twice the timeout and a minute
 * is long after any call could still be in flight, so a slow answer is never
 * written off while it is on its way; one that somehow is still gets to
 * replace the write-off with what it really cost.
 */
export const sweepAbandoned = Effect.fn('Llm.sweepAbandoned')(function* () {
  const settings = yield* LlmConfig
  const now = yield* Clock.currentTimeMillis
  return yield* writeOffAbandoned({
    reservedBefore: new Date(now - 2 * settings.timeoutMs - 60_000),
    now: new Date(now),
  })
})

/** how long a settled call stays on record: three years from its settlement */
export const LEDGER_RETENTION_YEARS = 3

/** the settlement instant before which a call's record has expired, as of `now` */
export const ledgerCutoff = (now: number): Date => {
  const cutoff = new Date(now)
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - LEDGER_RETENTION_YEARS)
  return cutoff
}

/**
 * Deletes the calls whose record has expired, a batch at a time until none
 * is left. Safe to run again or to stop halfway: each batch is its own
 * statement and the next run picks up where this one stopped. Needs no key,
 * no model and no tenant switch, because none of them decide how long the
 * record of a call is kept.
 */
export const purgeExpired = Effect.fn('Llm.purgeExpired')(function* (
  options: { readonly batch?: number; readonly maxBatches?: number } = {},
) {
  const now = yield* Clock.currentTimeMillis
  const settledBefore = ledgerCutoff(now)
  const limit = options.batch ?? 1000
  let total = 0
  for (let batch = 0; batch < (options.maxBatches ?? 100); batch++) {
    const deleted = yield* purgeExpiredCalls({ settledBefore, limit })
    total += deleted
    if (deleted < limit) break
  }
  return total
})

export const serviceLayer: Layer.Layer<
  Llm,
  never,
  LlmConfig | LlmPurposeCatalog | HttpClient.HttpClient
> = Layer.effect(Llm, make())

/** the sweep and the retention purge, every ten minutes while the server runs */
export const sweepLayer: Layer.Layer<never, never, LlmConfig | Orm> = Layer.effectDiscard(
  Effect.gen(function* () {
    const written = yield* sweepAbandoned()
    if (written > 0) yield* Effect.logInfo(`wrote off ${written} abandoned model calls`)
    const purged = yield* purgeExpired()
    if (purged > 0) yield* Effect.logInfo(`deleted ${purged} expired model call records`)
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning('model call sweep failed', cause)),
    Effect.repeat(Schedule.spaced(Duration.minutes(10))),
    Effect.forkScoped,
  ),
)
