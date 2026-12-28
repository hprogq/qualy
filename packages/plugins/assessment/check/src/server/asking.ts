import { Clock, Duration, Effect, Schema } from 'effect'
import { Llm, type LlmError, type LlmFeatures, type LlmService } from '@qualy/plugin-llm/server'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { TaskFailed, TaskPostponed } from '@qualy/plugin-tasks/server'
import { CHECK, type StepId } from '../ability.ts'
import { keepExchange } from './db.ts'
import type { PromptOf } from './prompts.ts'

// Every question to a model, the same way: which look it is for, on whose
// consent, what became of it, and both sides of it written down.

/**
 * There is nothing more to do for this look, and nothing is wrong: consent
 * was taken back, the institution closed it, another look took its place.
 */
export class LookOver extends Schema.TaggedError<LookOver>()('LookOver', {
  reason: Schema.String,
}) {}

/** this one question cannot be answered, however often it is asked; the rest of them can */
export class Unanswerable extends Schema.TaggedError<Unanswerable>()('Unanswerable', {
  reason: Schema.String,
}) {}

export type AskError = LookOver | Unanswerable | TaskFailed | TaskPostponed | QueryFailed

export interface Picture {
  /** what it is of, as it is written down: a file, a page of it, and the part */
  readonly of: string
  /** a jpeg in base64 */
  readonly jpeg: string
}

interface Asked {
  readonly step: StepId
  readonly prompt: PromptOf
  /** what is said, whole */
  readonly text: string
  readonly pictures: readonly Picture[]
  readonly maxOutputTokens: number
}

export interface Look {
  readonly tenantId: string
  readonly checkId: string
  /** a second model answers once the first was tried */
  readonly spare: boolean
  /** somebody has the claim open */
  readonly waitedFor: boolean
  /** asked just before anything is sent, and before an answer is taken */
  readonly basis: Effect.Effect<boolean, never, Orm>
}

/** yuan at list price: what one look may come to at most, in millionths */
const LOOK_MICROS = 500_000n
/** an allowance comes back with time, and not within a minute */
const UNTIL_BUDGET = 30 * 60
const UNTIL_PLACE = 30

/** what a refusal or a failure of the gateway means for the work */
const meaningOf = (error: LlmError): LookOver | Unanswerable | TaskFailed | TaskPostponed => {
  switch (error._tag) {
    case 'LLM_REFUSED':
      switch (error.reason) {
        case 'tenant-disabled':
        case 'needs-confirmation':
        case 'no-basis':
          return new LookOver({ reason: error.reason })
        case 'busy':
          return new TaskPostponed({ reason: 'busy', seconds: UNTIL_PLACE })
        case 'tenant-budget':
          return new TaskPostponed({ reason: 'tenant-budget', seconds: UNTIL_BUDGET })
        case 'input-rejected':
        case 'call-budget':
        case 'unconfigured':
        case 'not-permitted':
          return new Unanswerable({ reason: error.reason })
        case 'run-budget':
          return new TaskFailed({ reason: 'run-budget', final: true })
      }
    // eslint-disable-next-line no-fallthrough -- every reason above returns
    case 'LLM_RESULT_DISCARDED':
      return new LookOver({ reason: 'discarded' })
    case 'LLM_OUTPUT_INVALID':
      return new TaskFailed({ reason: 'answer-unreadable' })
    case 'LLM_PROVIDER_FAILED':
      switch (error.kind) {
        case 'rate-limited':
          return new TaskPostponed({
            reason: 'rate-limited',
            seconds: error.retryAfterSeconds ?? UNTIL_PLACE,
          })
        case 'incomplete':
          return new Unanswerable({ reason: 'answer-too-long' })
        default:
          return new TaskFailed({ reason: `provider-${error.kind}` })
      }
  }
}

export const askingOf = (llm: LlmService, look: Look) => {
  const through = <A>(
    { step, prompt, text, pictures }: Asked,
    call: Effect.Effect<
      { readonly value: A; readonly answered: string; readonly callId: string },
      LlmError,
      Orm | LlmFeatures
    >,
  ): Effect.Effect<A, AskError, Orm | LlmFeatures> =>
    call.pipe(
      Effect.mapError(meaningOf),
      Effect.tap(({ answered, callId }) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          keepExchange({
            tenantId: look.tenantId,
            checkId: look.checkId,
            callId,
            step,
            prompt: prompt.id,
            asked: text,
            pictures: pictures.map(({ of }) => of),
            answered,
            at: new Date(now),
          }),
        ),
      ),
      Effect.map(({ value }) => value),
      Effect.withSpan('Check.ask', { attributes: { step, prompt: prompt.id } }),
    )

  const said = ({ step, text, pictures, maxOutputTokens }: Asked) => ({
    tenantId: look.tenantId,
    capability: CHECK,
    step,
    spare: look.spare,
    waitedFor: look.waitedFor,
    run: { ref: `check:${look.checkId}`, budgetMicros: LOOK_MICROS },
    basis: look.basis,
    temperature: 0,
    maxOutputTokens,
    prompt: [
      {
        role: 'user' as const,
        content: [
          ...pictures.map(({ jpeg }) => ({
            type: 'file' as const,
            mediaType: 'image/jpeg',
            data: new Uint8Array(Buffer.from(jpeg, 'base64')),
          })),
          { type: 'text' as const, text },
        ],
      },
    ],
  })

  return {
    /** an answer of a given shape */
    object: <A, I extends Record<string, unknown>>(
      asked: Asked & { readonly schema: Schema.Codec<A, I>; readonly name: string },
    ) =>
      through(
        asked,
        llm
          .generateObject({ ...said(asked), schema: asked.schema, objectName: asked.name })
          .pipe(Effect.map(({ value, text, callId }) => ({ value, answered: text, callId }))),
      ),
    /** an answer in words, taken for what it is */
    words: (asked: Asked) =>
      through(
        asked,
        llm
          .generateText(said(asked))
          .pipe(Effect.map(({ value, callId }) => ({ value, answered: value, callId }))),
      ),
  }
}

export type Asking = ReturnType<typeof askingOf>

/** as long as one look may take, with a dozen pages to read one after another */
export const LOOK_TAKES = Duration.minutes(6)
export { Llm }
