import { Context, Data, Effect, Layer } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { type Contributed, ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import { announce } from '../live/events.ts'
import { insertItemRevision, itemOf, nextRevisionNo, revisionOf, setCurrentRevision } from './db.ts'
import { sameJson } from './same-json.ts'

// What a question is besides its own configuration, where another plugin
// keeps it: the clauses of a regulation it goes by, say.
//
// It is saved with the question and in the same act, and every version of the
// question says what it was. This plugin keeps those words as they are handed
// to it and never reads them.

export interface QuestionAt {
  readonly tenantId: string
  readonly batchId: string
  readonly itemId: string
}

/** what a keeper would not take, each by its path under what was sent */
export class QuestionPartRefused extends Data.TaggedError('QuestionPartRefused')<{
  readonly issues: readonly { readonly path: string; readonly reason: string }[]
}> {}

/**
 * Whoever keeps some of a question. Read with a query and nothing else, so
 * that it can be asked before there is any service.
 */
export interface QuestionPartKeeper {
  /** what it stands under in a version of a question: the plugin's own name */
  readonly key: string
  /** what the question has of it now, in words a version can keep; null for nothing */
  readonly held: (at: QuestionAt) => Effect.Effect<unknown, QueryFailed, Orm>
  /** the same as it is sent for another question to have it, of those words */
  readonly again: (held: unknown) => unknown
}

export const QuestionPartKeepers = ExtensionPoint.make<QuestionPartKeeper>(
  '@qualy/plugin-assessment/question-part-keepers',
  { phase: 'prepare' },
)

/** what every keeper has of a question, each under its own name */
export class QuestionParts extends Context.Service<
  QuestionParts,
  {
    readonly held: (at: QuestionAt) => Effect.Effect<Record<string, unknown>, QueryFailed, Orm>
    /** what has to be sent with another question for it to have the same */
    readonly again: (at: QuestionAt) => Effect.Effect<Record<string, unknown>, QueryFailed, Orm>
  }
>()('@qualy/plugin-assessment/QuestionParts') {
  static readonly of_ = (keepers: readonly QuestionPartKeeper[]) => {
    const each = (at: QuestionAt, say: (held: unknown, by: QuestionPartKeeper) => unknown) =>
      Effect.map(
        Effect.forEach(keepers, (keeper) =>
          Effect.map(keeper.held(at), (value) => ({ keeper, value })),
        ),
        (all) =>
          Object.fromEntries(
            all.flatMap(({ keeper, value }) =>
              value === null ? [] : [[keeper.key, say(value, keeper)] as const],
            ),
          ),
      )
    return QuestionParts.of({
      held: (at) => each(at, (held) => held),
      again: (at) => each(at, (held, { again }) => again(held)),
    })
  }
}

/** and puts in place what is sent with a question, in the transaction that saves it */
export interface QuestionPartWriter {
  readonly put: (
    at: QuestionAt,
    as: Principal,
    sent: unknown,
  ) => Effect.Effect<void, QuestionPartRefused | QueryFailed, Orm>
}

export interface QuestionPartWriterRegistration<R = never> {
  readonly key: string
  readonly bind: Effect.Effect<QuestionPartWriter, never, R>
}

export const QuestionPartWritersPoint = ExtensionPoint.make<
  QuestionPartWriterRegistration<unknown>
>('@qualy/plugin-assessment/question-part-writers', { phase: 'runtime' })

export class QuestionPartWriters extends Context.Service<
  QuestionPartWriters,
  {
    /** by the name each stands under; one nobody keeps is refused */
    readonly put: (
      at: QuestionAt,
      as: Principal,
      parts: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<void, QuestionPartRefused | QueryFailed, Orm>
  }
>()('@qualy/plugin-assessment/QuestionPartWriters') {
  static readonly of_ = (writers: ReadonlyMap<string, QuestionPartWriter>) =>
    QuestionPartWriters.of({
      put: Effect.fnUntraced(function* (at, as, parts) {
        for (const [key, sent] of Object.entries(parts)) {
          const writer = writers.get(key)
          if (writer === undefined) {
            return yield* new QuestionPartRefused({
              issues: [{ path: `parts.${key}`, reason: 'part-unknown' }],
            })
          }
          yield* writer.put(at, as, sent).pipe(
            Effect.catchTag(
              'QuestionPartRefused',
              ({ issues }) =>
                new QuestionPartRefused({
                  issues: issues.map(({ path, reason }) => ({
                    path: path === '' ? `parts.${key}` : `parts.${key}.${path}`,
                    reason,
                  })),
                }),
            ),
          )
        }
      }),
    })
}

export const bindQuestionPartWriters = <R>(
  contributions: readonly Contributed<QuestionPartWriterRegistration<R>>[],
) =>
  Effect.map(
    Effect.forEach(contributions, ({ value }) =>
      Effect.map(value.bind, (writer) => [value.key, writer] as const),
    ),
    (writers) => QuestionPartWriters.of_(new Map(writers)),
  )

/**
 * What a keeper says beside a write of its own, made anywhere but in the
 * saving of the question: that is a version of the question as well, by
 * whoever made it. The caller holds the round.
 */
export const questionPartsChanged = Effect.fn('Assessment.questionPartsChanged')(function* (
  at: QuestionAt,
  by: string,
) {
  const { tenantId, batchId, itemId } = at
  const item = yield* itemOf(tenantId, itemId)
  if (item === null || item.currentRevisionId === null) return
  const current = yield* revisionOf(tenantId, item.currentRevisionId)
  if (current === null) return
  const parts = yield* (yield* QuestionParts).held(at)
  if (sameJson(parts, current.parts)) return
  const revisionId = yield* insertItemRevision({
    tenantId,
    itemId,
    revisionNo: yield* nextRevisionNo(tenantId, itemId),
    entryChannels: current.entryChannels,
    formConfig: current.formConfig,
    scoringConfig: current.scoringConfig,
    scoringPlan: current.scoringPlan,
    reviewPolicy: current.reviewPolicy,
    displayConfig: current.displayConfig,
    parts,
    createdBy: by,
    reason: null,
  })
  yield* setCurrentRevision(tenantId, itemId, revisionId)
  yield* announce(tenantId, batchId, [{ kind: 'item-changed' }])
})

export const QuestionPart = {
  /** declares that this plugin keeps something of every question */
  keep: (keeper: QuestionPartKeeper): PluginFeature =>
    Plugin.contribute(QuestionPartKeepers, keeper),
  /** and takes it with the question when that is saved */
  write: <R>(registration: QuestionPartWriterRegistration<R>): PluginFeature =>
    Plugin.contribute(QuestionPartWritersPoint, registration),

  provider: Plugin.provideExtension(QuestionPartKeepers, {
    compile: (contributions) =>
      Layer.succeed(QuestionParts, QuestionParts.of_(contributions.map(({ value }) => value))),
  }),
  writerProvider: Plugin.provideExtension(QuestionPartWritersPoint, {
    compile: (contributions) =>
      Layer.effect(QuestionPartWriters, bindQuestionPartWriters(contributions)),
  }),
}
