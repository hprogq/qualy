import { Clock, Effect, Schema } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import {
  type LlmError,
  type LlmFeatures,
  type LlmService,
  outcomeOf,
  type Ranked,
} from '@qualy/plugin-llm/server'
import { TaskFailed, TaskPostponed } from '@qualy/plugin-tasks/server'
import { LIBRARY, type StepId } from '../ability.ts'
import { keepExchange } from './exchanges.ts'
import type { PromptOf } from './prompts.ts'

// Every question to a model, the same way, and both sides of it written down.
//
// An institution need not have opened this, and nothing here needs it to: a
// question nobody may ask, or nobody can answer, comes back as `Unasked`, and
// whoever asked goes on without the answer.

/** there is no answer to be had: not opened, not configured, or not to be had from this file */
export class Unasked extends Schema.TaggedError<Unasked>()('Unasked', {
  reason: Schema.String,
  /** somebody was asked, and could make nothing of it */
  tried: Schema.Boolean,
}) {}

export type AskError = Unasked | TaskFailed | TaskPostponed | QueryFailed

export interface Picture {
  /** what it is of, as it is written down: an edition and a page of it */
  readonly of: string
  /** a jpeg in base64 */
  readonly jpeg: string
}

interface Asked {
  readonly step: Exclude<StepId, 'place' | 'order'>
  readonly prompt: PromptOf
  /** what is said, whole */
  readonly text: string
  readonly pictures?: readonly Picture[]
  readonly maxOutputTokens: number
}

export interface Asker {
  readonly tenantId: string
  /** what it is asked for: an edition, or a question of a round */
  readonly subject: string
  /** a second model answers once the first was tried */
  readonly spare?: boolean
  /** somebody is waiting for the answer */
  readonly waitedFor?: boolean
}

/** yuan at list price: what may be asked for one subject, in millionths */
const SUBJECT_MICROS = 5_000_000n

const meaningOf = (error: LlmError): Unasked | TaskFailed | TaskPostponed => {
  const outcome = outcomeOf(error)
  switch (outcome.means) {
    case 'over':
    case 'unanswerable':
      return new Unasked({
        reason: outcome.reason,
        // a question that never left was put to nobody
        tried: error._tag !== 'LLM_REFUSED' || error.reason === 'input-rejected',
      })
    case 'later':
      return new TaskPostponed({ reason: outcome.reason, seconds: outcome.seconds })
    case 'failed':
      return new TaskFailed({ reason: outcome.reason, final: outcome.final })
  }
}

export const askingOf = (llm: LlmService, asker: Asker) => {
  const common = (step: StepId) => ({
    tenantId: asker.tenantId,
    capability: LIBRARY,
    step,
    spare: asker.spare ?? false,
    waitedFor: asker.waitedFor ?? false,
    run: { ref: `library:${asker.subject}`, budgetMicros: SUBJECT_MICROS },
  })
  const said = ({ step, text, pictures = [], maxOutputTokens }: Asked) => ({
    ...common(step),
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
  const through = <A>(
    { step, prompt, text, pictures = [] }: Asked,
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
            tenantId: asker.tenantId,
            subject: asker.subject,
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
      Effect.withSpan('Library.ask', { attributes: { step, prompt: prompt.id } }),
    )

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
    /** where texts stand among all others, and by whose reckoning */
    place: (
      texts: readonly string[],
    ): Effect.Effect<
      { readonly vectors: readonly (readonly number[])[]; readonly profile: string },
      AskError,
      Orm | LlmFeatures
    > => llm.embed({ ...common('place'), texts }).pipe(Effect.mapError(meaningOf)),
    /** passages in the order in which they answer, the best first */
    order: (
      query: string,
      documents: readonly string[],
      top: number,
    ): Effect.Effect<readonly Ranked[], AskError, Orm | LlmFeatures> =>
      llm.rank({ ...common('order'), query, documents, top }).pipe(Effect.mapError(meaningOf)),
  }
}

export type Asking = ReturnType<typeof askingOf>
