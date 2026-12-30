import { Clock, Duration, Effect, Schema } from 'effect'
import {
  Llm,
  type LlmError,
  type LlmFeatures,
  type LlmService,
  outcomeOf,
} from '@qualy/plugin-llm/server'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { TaskFailed, TaskPostponed } from '@qualy/plugin-tasks/server'
import { CHECK, type StepId, STEPS } from '../ability.ts'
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
  /** whether they agree to what a step is sent: asked just before it is, and before an answer is taken */
  readonly basis: (step: StepId) => Effect.Effect<boolean, never, Orm>
}

/** the gateway's word for an answer that filled all the room it had */
const RAN_ON = 'answer-too-long'

/** yuan at list price: what one look may come to at most, in millionths */
const LOOK_MICROS = 500_000n
/** what a refusal or a failure of the gateway means for the work */
const meaningOf = (error: LlmError): LookOver | Unanswerable | TaskFailed | TaskPostponed => {
  const outcome = outcomeOf(error)
  switch (outcome.means) {
    case 'over':
      return new LookOver({ reason: outcome.reason })
    case 'unanswerable':
      return new Unanswerable({ reason: outcome.reason })
    case 'later':
      return new TaskPostponed({ reason: outcome.reason, seconds: outcome.seconds })
    case 'failed':
      return new TaskFailed({ reason: outcome.reason, final: outcome.final })
  }
}

export const askingOf = (llm: LlmService, look: Look) => {
  /** a step the look does without where they have not agreed to what it alone is sent */
  const agreedTo = (step: StepId) =>
    STEPS.some((one) => one.id === step && 'optional' in one)
      ? Effect.flatMap(look.basis(step), (agreed) =>
          agreed ? Effect.void : Effect.fail(new Unanswerable({ reason: 'not-agreed' })),
        )
      : Effect.void

  const through = <A>(
    { step, prompt, text, pictures }: Asked,
    call: Effect.Effect<
      { readonly value: A; readonly answered: string; readonly callId: string },
      LlmError,
      Orm | LlmFeatures
    >,
  ): Effect.Effect<A, AskError, Orm | LlmFeatures> =>
    Effect.andThen(agreedTo(step), Effect.mapError(call, meaningOf)).pipe(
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

  const common = (step: StepId, spare = look.spare) => ({
    tenantId: look.tenantId,
    capability: CHECK,
    step,
    spare,
    waitedFor: look.waitedFor,
    run: { ref: `check:${look.checkId}`, budgetMicros: LOOK_MICROS },
    basis: look.basis(step),
  })
  const said = ({ step, text, pictures, maxOutputTokens }: Asked, spare = look.spare) => ({
    ...common(step, spare),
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
    /**
     * An answer of a given shape. One that never came to its end is asked for
     * once more, of the other model: hardly ever is it too much to write down,
     * and nearly always a model that wrote the same line over and over.
     */
    object: <A, I extends Record<string, unknown>>(
      asked: Asked & { readonly schema: Schema.Codec<A, I>; readonly name: string },
    ) => {
      const answeredBy = (spare: boolean) =>
        through(
          asked,
          llm
            .generateObject({ ...said(asked, spare), schema: asked.schema, objectName: asked.name })
            .pipe(Effect.map(({ value, text, callId }) => ({ value, answered: text, callId }))),
        )
      return look.spare
        ? answeredBy(true)
        : answeredBy(false).pipe(
            Effect.catchIf(
              (error) => error._tag === 'Unanswerable' && error.reason === RAN_ON,
              () => answeredBy(true),
            ),
          )
    },
    /** an answer in words, taken for what it is */
    words: (asked: Asked) =>
      through(
        asked,
        llm
          .generateText(said(asked))
          .pipe(Effect.map(({ value, callId }) => ({ value, answered: value, callId }))),
      ),
    /** where texts stand among one another by what they mean, one list of figures to each */
    place: (
      texts: readonly string[],
    ): Effect.Effect<readonly (readonly number[])[], AskError, Orm | LlmFeatures> =>
      Effect.andThen(
        agreedTo('place'),
        llm.embed({ ...common('place'), texts }).pipe(
          Effect.mapError(meaningOf),
          Effect.map(({ vectors }) => vectors),
        ),
      ),
  }
}

export type Asking = ReturnType<typeof askingOf>

/** as long as one look may take, with a dozen pages to read one after another */
export const LOOK_TAKES = Duration.minutes(6)
export { Llm }
