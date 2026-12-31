import { Context, Effect, Layer } from 'effect'
import { type Contributed, ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import type { Text } from '@qualy/text'

// What became of something a question goes by since it was set up: the formula
// it is scored by has a newer version, a regulation it quotes is out of force.
//
// Nothing changes for a question by itself. It is for whoever runs the round
// to look at, so they are told which questions it is about and what of them it
// is - and only whoever keeps the thing can say.

export interface QuestionNewsTeller {
  /** the questions of a round it is news for, as far as whoever asks may take the newer one */
  readonly of: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<readonly string[]>
}

export interface QuestionNewsRegistration<R = never> {
  /** the plugin's own name, and what of it this is */
  readonly key: string
  /** what it is about, as a sentence names it */
  readonly name: Text
  /** there is a newer version than the one it goes by, or it is in force no more */
  readonly how: 'newer' | 'withdrawn'
  /** which part of a question's settings it is taken in */
  readonly part: 'scoring' | 'basis'
  readonly bind: Effect.Effect<QuestionNewsTeller, never, R>
}

export const QuestionNewsPoint = ExtensionPoint.make<QuestionNewsRegistration<unknown>>(
  '@qualy/plugin-assessment/question-news',
  { phase: 'runtime' },
)

export type QuestionNewsOf = Pick<QuestionNewsRegistration, 'key' | 'name' | 'how' | 'part'>

export class QuestionNews extends Context.Service<
  QuestionNews,
  {
    /** by the question, everything there is news of, in the order of the plugins */
    readonly of: (
      tenantId: string,
      batchId: string,
      as: Principal,
    ) => Effect.Effect<ReadonlyMap<string, readonly QuestionNewsOf[]>>
  }
>()('@qualy/plugin-assessment/QuestionNews') {}

export const bindQuestionNews = <R>(
  contributions: readonly Contributed<QuestionNewsRegistration<R>>[],
) =>
  Effect.map(
    Effect.forEach(contributions, ({ value: { bind, key, name, how, part } }) =>
      Effect.map(bind, (teller) => ({ teller, says: { key, name, how, part } })),
    ),
    (tellers) =>
      QuestionNews.of({
        of: Effect.fn('Assessment.questionNews')(function* (tenantId, batchId, as) {
          const found = new Map<string, readonly QuestionNewsOf[]>()
          for (const { teller, says } of tellers) {
            for (const itemId of new Set(yield* teller.of(tenantId, batchId, as))) {
              found.set(itemId, [...(found.get(itemId) ?? []), says])
            }
          }
          return found
        }),
      }),
  )

export const News = {
  /** declares that this plugin knows what becomes of something questions go by */
  tell: <R>(registration: QuestionNewsRegistration<R>): PluginFeature =>
    Plugin.contribute(QuestionNewsPoint, registration),
  provider: Plugin.provideExtension(QuestionNewsPoint, {
    compile: (contributions) => Layer.effect(QuestionNews, bindQuestionNews(contributions)),
  }),
}
