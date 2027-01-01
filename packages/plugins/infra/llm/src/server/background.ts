import { Clock, Duration, Effect, Exit, Option, Schema, Semaphore } from 'effect'
import { AiError, LanguageModel, Prompt } from 'effect/ai'
import * as OpenAiLanguageModel from '@effect/ai-openai-compat/OpenAiLanguageModel'
import { inTransaction, type Orm } from '@qualy/plugin-database/server'
import {
  LlmOutputInvalid,
  LlmProviderFailed,
  LlmRefused,
  LlmResultDiscarded,
  type LlmError,
} from '../errors.ts'
import { classesOf, stepsOf } from '../plugin.ts'
import { strictestOf, type ModelKind, type ModelProfile } from '../profiles.ts'
import {
  classify,
  failureOf,
  issueOf,
  misuse,
  outputCode,
  outputInvalid,
  RUN_REF,
  type Calls,
} from './calls.ts'
import { creditMicros, inForce, type LlmSettings } from './config.ts'
import {
  bytesSent,
  creditMicrosOf,
  inspectPrompt,
  REQUEST_FRAMING_TOKENS,
  reservationMicros,
  schemaBytes,
  usageOf,
  type TokenUsage,
} from './cost.ts'
import { routeOf, spareOf } from './disclosure.ts'
import { LlmFeatures } from './features.ts'
import type { Outflow } from './pace.ts'
import type { Reach } from './providers.ts'
import type { Ranked } from './rerank.ts'

// What an ability asks with nobody there to ask it: for an institution, under
// what that institution opened. One question and its answer at a time, of
// whichever kind of model the step is for.

/** what every such question says, whatever is asked */
export interface AskedFor {
  readonly tenantId: string
  /** the ability that asks, by the code it was declared with */
  readonly capability: string
  /** which of its steps this is; named exactly where the ability declares any */
  readonly step?: string
  /**
   * Asks the second model named for it, where there is one: for a caller that
   * tried the first and was not answered.
   */
  readonly spare?: boolean
  /**
   * Whether somebody waits for this one. It then takes a place among the
   * conversations, and the pace kept for the background does not hold it up.
   */
  readonly waitedFor?: boolean
  /**
   * The caller's unit of work, when several calls share one allowance. The
   * ref is an internal reference, `kind:uuid` or `kind:uuid:uuid`, never
   * anything a person wrote.
   */
  readonly run?: { readonly ref: string; readonly credits: number } | undefined
  /**
   * Whether what the ability's declaration says must hold for this data holds
   * now. Brought exactly when the declaration names a basis. Asked once the
   * budget is held and before anything is sent, and again before the answer
   * is handed over; whoever keeps the answer asks a last time in the
   * transaction that keeps it.
   */
  readonly basis?: Effect.Effect<boolean, never, Orm>
}

interface Worded {
  readonly prompt: Prompt.RawInput
  /** the longest answer this call needs, within the model's own limit; also what its budget is reserved against */
  readonly maxOutputTokens: number
  /** how freely it may word things; nothing said leaves it to the provider */
  readonly temperature?: number
}

/** one question with an answer in words */
export interface GenerateTextRequest extends AskedFor, Worded {}

/**
 * One question with an answer of a given shape.
 *
 * Not every model is held to the shape by its provider (profiles.ts), so the
 * prompt describes it as well, with the fields in the order in which one comes
 * to them.
 */
export interface GenerateObjectRequest<A, I extends Record<string, unknown>, R>
  extends AskedFor, Worded {
  readonly schema: Schema.Codec<A, I, R>
  readonly objectName: string
}

export interface EmbedRequest extends AskedFor {
  readonly texts: readonly string[]
}

export interface RankRequest extends AskedFor {
  readonly query: string
  readonly documents: readonly string[]
  /** how many of the best to answer with */
  readonly top: number
}

export interface Answered<A> {
  readonly value: A
  readonly callId: string
  readonly profile: string
  readonly usage: TokenUsage | undefined
  /** what the ledger charges the call */
  readonly costMicros: bigint
}

export interface GenerateObjectResult<A> extends Answered<A> {
  /** the answer as it came, before it was read */
  readonly text: string
}

export interface Embedded {
  /** one for each text, in their order */
  readonly vectors: readonly (readonly number[])[]
  /** which model made them: vectors of two models have nothing to do with each other */
  readonly profile: string
}

/** as many texts as every provider takes at once */
const EMBED_AT_ONCE = 10

/** what the ledger calls an answer that ran into its limit */
const CUT_SHORT = 'output-cut-short'

/** an answer that came and is not what was asked for */
class Unreadable extends Error {
  readonly _tag = 'Unreadable'
  readonly code: string
  readonly issue: string
  constructor(code: string, issue: string) {
    super(code)
    this.code = code
    this.issue = issue.length > 2000 ? `${issue.slice(0, 2000)}…` : issue
  }
}

const cutShort = () => new Unreadable(CUT_SHORT, 'the answer ran into its limit')

const utf8 = new TextEncoder()
const bytesOf = (texts: readonly string[]) =>
  texts.reduce((sum, text) => sum + utf8.encode(text).length, 0)

/** an object out of an answer in words, however it is dressed */
export const readObject = <A, I extends Record<string, unknown>, R>(
  schema: Schema.Codec<A, I, R>,
  text: string,
): Effect.Effect<A, Unreadable, R> =>
  Effect.gen(function* () {
    const bare = text
      .trim()
      .replace(/^```[a-z]*\s*/i, '')
      .replace(/\s*```$/, '')
    if (bare === '') return yield* Effect.fail(new Unreadable('output-empty', 'nothing came'))
    const parsed = yield* Effect.try({
      try: () => JSON.parse(bare) as unknown,
      catch: () => new Unreadable('output-malformed-json', 'not json'),
    })
    return yield* Schema.decodeUnknownEffect(schema)(parsed).pipe(
      Effect.mapError((error) => new Unreadable('output-schema-mismatch', error.message)),
    )
  })

export const makeBackground = (deps: {
  readonly settings: LlmSettings
  readonly calls: Calls
  readonly reaches: ReadonlyMap<string, Reach>
  /** the places for calls: for whoever waits, and for the rest */
  readonly lanes: { readonly waited: Semaphore.Semaphore; readonly background: Semaphore.Semaphore }
  /** how much of what nobody waits for goes out in a second */
  readonly uploads: Outflow
}) => {
  const { settings, calls, reaches, lanes, uploads } = deps

  /**
   * One call, through every gate.
   *
   * The basis is asked once the budget is held and before anything is sent,
   * so a consent withdrawn while the call waited its turn is a call never
   * made. When the answer is here everything is asked again: one that comes
   * back after the ability was closed is on record, and not handed over.
   */
  const through = <A, R>(
    request: AskedFor,
    how: {
      readonly kind: ModelKind
      /** what the call may come to at most, or why it is not one to be made */
      readonly measure: (profile: ModelProfile) => Effect.Effect<bigint, LlmRefused>
      /** how many bytes it sends, or nearly */
      readonly sends: number
      /** sends it, and says what was used as soon as that is known, whatever becomes of the rest */
      readonly send: (
        profile: ModelProfile,
        reach: Reach,
        told: (usage: TokenUsage | undefined) => void,
      ) => Effect.Effect<A, AiError.AiError | Unreadable, R>
    },
  ): Effect.Effect<Answered<A>, LlmError, Orm | LlmFeatures | R> =>
    Effect.gen(function* () {
      // A call made inside a business transaction would put its ledger row
      // on that transaction's connection, and a later failure there would
      // roll back the record of a request that was really sent.
      if (yield* inTransaction) {
        return yield* misuse('called inside a database transaction; call the model outside it')
      }
      if (request.run !== undefined && !RUN_REF.test(request.run.ref)) {
        return yield* misuse('run ref is not kind:uuid')
      }
      const { tenantId, capability } = request
      const features = yield* LlmFeatures
      const ability = features.declared(capability)
      if (!ability) return yield* misuse(`${capability} is not declared as an ability`)
      const steps = stepsOf(ability)
      const step = steps.find(({ id }) => id === request.step)
      if (request.step !== undefined && !step) {
        return yield* misuse(`${capability} declares no step "${request.step}"`)
      }
      if (ability.kind === 'conversation' && steps.length === 0) {
        return yield* misuse(`${capability} is not declared as a background ability`)
      }
      if (steps.length > 0 && !step) {
        return yield* misuse(`${capability} was asked for without one of its steps`)
      }
      const named = ability.kind === 'background' ? ability.basis : undefined
      if ((named === undefined) !== (request.basis === undefined)) {
        return yield* misuse(
          named
            ? `${capability} was asked for without a check of its basis`
            : `${capability} declares no basis to check`,
        )
      }
      const basis = request.basis ?? Effect.succeed(true)
      const classes = classesOf(ability, step)
      const now = inForce(settings, yield* Clock.currentTimeMillis)
      const first = routeOf(now, capability, classes, step)
      if (typeof first === 'string') return yield* Effect.fail(new LlmRefused({ reason: first }))
      const profile = (request.spare && spareOf(now, capability, classes, step)) || first
      if (profile.kind !== how.kind) {
        return yield* misuse(
          `${profile.code} answers for ${capability}, and is no ${how.kind} model`,
        )
      }
      const reserved = yield* how.measure(profile)
      if (creditMicrosOf(profile, reserved) > settings.budgets.callMicros) {
        return yield* Effect.fail(new LlmRefused({ reason: 'call-budget' }))
      }
      const reach = reaches.get(profile.code)!

      return yield* Effect.scoped(
        Effect.gen(function* () {
          const places = request.waitedFor ? lanes.waited : lanes.background
          const admitted = yield* Semaphore.takeScoped(places, 1).pipe(
            Effect.andThen(
              request.waitedFor
                ? reach.pace.note
                : Effect.andThen(reach.pace.take, uploads(how.sends)),
            ),
            Effect.timeoutOption(Duration.millis(settings.queueTimeoutMs)),
          )
          if (Option.isNone(admitted)) return yield* Effect.fail(new LlmRefused({ reason: 'busy' }))

          const callId = yield* calls
            .reserve({
              tenantId,
              userId: null,
              refusal: features.refusal(tenantId, capability, { step: step?.id, lock: true }),
              code: capability,
              step: step?.id,
              dataClass: strictestOf(classes),
              profile,
              runRef: request.run?.ref ?? null,
              runBudget: request.run && creditMicros(request.run.credits),
              reservedCostMicros: reserved,
            })
            .pipe(Effect.catchTag('QueryFailed', Effect.die))

          const founded = yield* basis.pipe(
            // whatever became of the question, the call it held a budget for
            // was not made
            Effect.onExit((exit) =>
              Exit.isSuccess(exit) && exit.value
                ? Effect.void
                : Effect.flatMap(Clock.currentTimeMillis, (startedAt) =>
                    calls.settle(callId, 'failed', {
                      profile,
                      usage: undefined,
                      reserved,
                      withoutUsage: 'nothing',
                      startedAt,
                      errorCode: 'no-basis',
                    }),
                  ).pipe(Effect.orDie),
            ),
          )
          if (!founded) return yield* Effect.fail(new LlmRefused({ reason: 'no-basis' }))
          const startedAt = yield* Clock.currentTimeMillis

          // Taken from the provider's answer before any of it is decoded, so one
          // that fails the schema still tells us what it cost.
          let usage: TokenUsage | undefined
          const outcome = yield* how
            .send(profile, reach, (told) => {
              usage = told
            })
            .pipe(
              Effect.timeoutOrElse({
                duration: Duration.millis(settings.timeoutMs),
                orElse: () => Effect.succeed('timed-out' as const),
              }),
              Effect.exit,
              // A caller that gives up aborts the request, and the call is written
              // off as unknown: the provider may have finished and billed before
              // the abort reached it.
              Effect.onInterrupt(() =>
                calls
                  .settle(callId, 'unknown', {
                    profile,
                    usage,
                    reserved,
                    withoutUsage: 'reservation',
                    startedAt,
                    errorCode: 'interrupted',
                  })
                  .pipe(Effect.ignore),
              ),
            )

          const fields = { profile, usage, reserved, startedAt }
          if (Exit.isSuccess(outcome)) {
            if (outcome.value === 'timed-out') {
              yield* calls
                .settle(callId, 'unknown', {
                  ...fields,
                  usage: undefined,
                  withoutUsage: 'reservation',
                  errorCode: 'timeout',
                })
                .pipe(Effect.orDie)
              return yield* Effect.fail(new LlmProviderFailed({ callId, kind: 'unreachable' }))
            }
            const cost = yield* calls
              .settle(callId, 'succeeded', {
                ...fields,
                withoutUsage: 'reservation',
                errorCode: null,
              })
              .pipe(Effect.orDie)
            const closed = yield* features.refusal(tenantId, capability, { step: step?.id })
            if (closed !== null || !(yield* basis)) {
              return yield* Effect.fail(new LlmResultDiscarded({ callId }))
            }
            return {
              value: outcome.value,
              callId,
              profile: profile.code,
              usage,
              costMicros: cost,
            }
          }
          const unread = Option.getOrUndefined(Exit.findErrorOption(outcome))
          if (unread instanceof Unreadable) {
            yield* calls
              .settle(callId, 'invalid_output', {
                ...fields,
                withoutUsage: 'reservation',
                errorCode: unread.code,
              })
              .pipe(Effect.orDie)
            return yield* Effect.fail(
              // asked again it would run into the same limit: not a slip, but too much
              unread.code === CUT_SHORT
                ? new LlmProviderFailed({ callId, kind: 'incomplete' })
                : new LlmOutputInvalid({ callId, issue: unread.issue }),
            )
          }
          const failure = failureOf(outcome)
          if (failure.provider === undefined) {
            yield* calls
              .settle(callId, 'unknown', {
                ...fields,
                withoutUsage: 'reservation',
                errorCode: 'defect',
              })
              .pipe(Effect.orDie)
            return yield* Effect.die(failure.defect)
          }
          if (outputInvalid(failure.provider)) {
            yield* calls
              .settle(callId, 'invalid_output', {
                ...fields,
                withoutUsage: 'reservation',
                errorCode: outputCode(failure.provider),
              })
              .pipe(Effect.orDie)
            return yield* Effect.fail(
              new LlmOutputInvalid({ callId, issue: issueOf(failure.provider) }),
            )
          }
          const { kind, code, nothingGenerated, ...said } = classify(failure.provider)
          yield* calls
            .settle(callId, nothingGenerated ? 'failed' : 'unknown', {
              ...fields,
              withoutUsage: nothingGenerated ? 'nothing' : 'reservation',
              errorCode: code,
            })
            .pipe(Effect.orDie)
          return yield* Effect.fail(new LlmProviderFailed({ callId, kind, ...said }))
        }),
      )
    })

  /** what a question in words may come to, held against what its model takes */
  const measureWords =
    (request: AskedFor & Worded, prompt: Prompt.Prompt, shape: (profile: ModelProfile) => number) =>
    (profile: ModelProfile) =>
      Effect.gen(function* () {
        const { maxOutputTokens } = request
        if (
          !Number.isInteger(maxOutputTokens) ||
          maxOutputTokens < 1 ||
          maxOutputTokens > profile.maxOutputTokens
        ) {
          return yield* misuse(
            `maxOutputTokens ${maxOutputTokens} is outside 1..${profile.maxOutputTokens} for ${profile.code}`,
          )
        }
        const inspected = inspectPrompt(prompt, profile, shape(profile))
        if (!inspected.ok) {
          return yield* Effect.fail(
            new LlmRefused({
              reason:
                inspected.reason === 'images-not-supported' ? 'not-permitted' : 'input-rejected',
            }),
          )
        }
        return reservationMicros({ profile, inputTokens: inspected.inputTokens, maxOutputTokens })
      })

  /** how a model is spoken to in words, with what it used told as soon as it is known */
  const spoken = <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    request: Worded,
    reach: Reach,
    told: (usage: TokenUsage | undefined, finished?: string) => void,
    asJson = false,
  ) =>
    effect.pipe(
      OpenAiLanguageModel.withConfigOverride({
        max_output_tokens: request.maxOutputTokens,
        ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
        // handed on as it is: the module itself knows only the form with a schema
        ...(asJson ? { response_format: { type: 'json_object' } } : {}),
      }),
      Effect.provideService(LanguageModel.LanguageModel, reach.chat!),
      Effect.provide(
        LanguageModel.layerProviderTransformer({
          generateText: Effect.tap((parts) =>
            Effect.sync(() => {
              const finish = parts.find((part) => part.type === 'finish')
              told(usageOf(finish?.usage), finish?.reason)
            }),
          ),
          streamText: (stream) => stream,
        }),
      ),
    )

  /** an answer in words, whole */
  const words = (
    request: Worded,
    prompt: Prompt.Prompt,
    reach: Reach,
    told: (usage: TokenUsage | undefined) => void,
    asJson = false,
  ) =>
    spoken(LanguageModel.generateText({ prompt }), request, reach, told, asJson).pipe(
      Effect.flatMap((answer) =>
        answer.finishReason === 'length' ? Effect.fail(cutShort()) : Effect.succeed(answer.text),
      ),
    )

  const generateText = (request: GenerateTextRequest) => {
    const prompt = Prompt.make(request.prompt)
    return through(request, {
      kind: 'chat',
      measure: measureWords(request, prompt, () => 0),
      sends: bytesSent(prompt),
      send: (_, reach, told) => words(request, prompt, reach, told),
    })
  }

  const generateObject = <A, I extends Record<string, unknown>, R>(
    request: GenerateObjectRequest<A, I, R>,
  ): Effect.Effect<GenerateObjectResult<A>, LlmError, Orm | LlmFeatures | R> => {
    const prompt = Prompt.make(request.prompt)
    return through(request, {
      kind: 'chat',
      measure: measureWords(request, prompt, (profile) =>
        profile.answers === 'schema' ? schemaBytes(request.schema) : 0,
      ),
      sends: bytesSent(prompt),
      send: (profile, reach, told) =>
        profile.answers === 'schema'
          ? Effect.suspend(() => {
              let ended: string | undefined
              return spoken(
                LanguageModel.generateObject({
                  prompt,
                  schema: request.schema as never,
                  objectName: request.objectName,
                }),
                request,
                reach,
                (usage, finished) => {
                  told(usage)
                  ended = finished
                },
              ).pipe(
                Effect.map((answer) => ({
                  object: answer.value as unknown as A,
                  text: answer.text,
                })),
                // half an object reads as a broken one, and is not that
                Effect.mapError((error) => (ended === 'length' ? cutShort() : error)),
              )
            })
          : words(request, prompt, reach, told, profile.answers === 'json').pipe(
              Effect.flatMap((text) =>
                Effect.map(readObject(request.schema, text), (object) => ({ object, text })),
              ),
            ),
    }).pipe(
      Effect.map(({ value, ...rest }) => ({ ...rest, value: value.object, text: value.text })),
    )
  }

  /** counted in tokens at most: a byte-level tokenizer makes no more than there are bytes */
  const measureTexts = (tokens: number) => (profile: ModelProfile) =>
    Effect.succeed(
      reservationMicros({
        profile,
        inputTokens: REQUEST_FRAMING_TOKENS + tokens,
        maxOutputTokens: 0,
      }),
    )
  const counted = (tokens: number | undefined): TokenUsage | undefined =>
    tokens === undefined
      ? undefined
      : { inputTokens: tokens, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 }

  const embed = Effect.fn('Llm.embed')(function* (request: EmbedRequest) {
    if (request.texts.length === 0 || request.texts.some((text) => text.trim() === '')) {
      return yield* misuse('nothing to place among other words')
    }
    const batches: (readonly string[])[] = []
    for (let at = 0; at < request.texts.length; at += EMBED_AT_ONCE) {
      batches.push(request.texts.slice(at, at + EMBED_AT_ONCE))
    }
    const answers = yield* Effect.forEach(
      batches,
      (texts) =>
        through(request, {
          kind: 'embedding',
          measure: measureTexts(bytesOf(texts)),
          sends: bytesOf(texts),
          send: (_, reach, told) =>
            reach.embed!(texts).pipe(
              Effect.tap((answer) => Effect.sync(() => told(counted(answer.usage?.total_tokens)))),
              Effect.flatMap(({ data }) => {
                const vectors = data
                  .toSorted((a, b) => a.index - b.index)
                  .map(({ embedding }) => embedding)
                return vectors.length === texts.length &&
                  vectors.every((vector) => typeof vector !== 'string')
                  ? Effect.succeed(vectors)
                  : Effect.fail(new Unreadable('output-schema-mismatch', 'not one vector a text'))
              }),
            ),
        }),
      { concurrency: 2 },
    )
    return {
      vectors: answers.flatMap(({ value }) => value),
      profile: answers[0]!.profile,
    } satisfies Embedded
  })

  const rank = Effect.fn('Llm.rank')(function* (request: RankRequest) {
    const { query, documents, top } = request
    if (query.trim() === '' || documents.length === 0 || top < 1) {
      return yield* misuse('nothing to put in order')
    }
    const answer = yield* through(request, {
      kind: 'rerank',
      // every passage is read together with the question
      measure: measureTexts(bytesOf([query]) * documents.length + bytesOf(documents)),
      sends: bytesOf([query]) + bytesOf(documents),
      send: (_, reach, told) =>
        reach.rank!({ query, documents, top }).pipe(
          Effect.map(({ ranked, tokens }) => {
            told(counted(tokens))
            return ranked
          }),
        ),
    })
    return answer.value satisfies readonly Ranked[]
  })

  return { generateText, generateObject, embed, rank }
}
