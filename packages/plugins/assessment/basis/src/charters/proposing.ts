import { Effect } from 'effect'
import { type BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import {
  type AssessmentClaims,
  type AssessmentConfigurationAccess,
  type AssessmentItemCandidates,
  promptWords,
  type QuestionAsked,
  type ScoringAuthoringPolicyCatalog,
  type ScoringRuntimeCatalog,
} from '@qualy/plugin-assessment/plugin'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import type { LlmFeatures } from '@qualy/plugin-llm/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { displayTitle } from '@qualy/value-schema'
import {
  type About,
  draftedPoints,
  type PointDraft,
  type PointDrafts,
  relatedClauses,
} from '../drafts/pointing.ts'
import { NoModel } from '../errors.ts'
import { pointsOf } from '../points/db.ts'
import { findClauses, joinedOrders } from '../search/finding.ts'
import { type Asking, askingOf, type AskError } from './asking.ts'
import { type BindingMethods, type FoundClause, quoted, saidIn } from './binding.ts'
import type { LibraryContext } from './context.ts'
import type { RoundReach } from './round-reach.ts'

// What a model proposes to whoever runs a round: the clauses a question is
// judged by, found among everything the round may go by, and the points that
// follow from those it goes by already.

export interface RelatedClause extends FoundClause {
  readonly about: About
}

type Refusal = BatchNotFound | ItemNotFound | AccessDenied | NoModel

/** a question as it stands where it is being set up, saved or not */
export type Written = Parameters<AssessmentItemCandidates['Service']['describe']>[2]
/** the same, or one as it is saved */
export type Asked = Written | { readonly itemId: string }

type Scoring = ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog

export interface ProposingMethods {
  readonly related: (
    as: Principal,
    batchId: string,
    question: Asked,
  ) => Effect.Effect<readonly RelatedClause[], Refusal, Scoring>
  readonly draftPoints: (
    as: Principal,
    batchId: string,
    input: {
      readonly question: Asked
      /** what it goes by, and is judged by already, as that stands there */
      readonly clauseIds: readonly string[]
      readonly known: readonly string[]
    },
  ) => Effect.Effect<
    Omit<PointDrafts, 'points'> & {
      readonly points: readonly (Omit<PointDraft, 'from'> & {
        readonly from: readonly FoundClause[]
      })[]
    },
    Refusal,
    Scoring
  >
}

/** as many clauses as a model reads against one question */
const READ = 24
/** as many fields as are looked up by themselves */
const FIELDS = 8

export const makeProposing = (
  { withDb, llm }: LibraryContext,
  rounds: AssessmentConfigurationAccess['Service'],
  reach: RoundReach,
  items: AssessmentItemCandidates['Service'],
  claims: AssessmentClaims['Service'],
  named: BindingMethods['named'],
): ProposingMethods => {
  /** somebody waits for it, and is told at once where there is nobody to ask */
  const answered = <A, R>(asked: Effect.Effect<A, AskError, R>) =>
    asked.pipe(
      Effect.catchTags({
        Unasked: () => Effect.fail(new NoModel({ reason: 'none' })),
        TaskFailed: () => Effect.fail(new NoModel({ reason: 'failed' })),
        TaskPostponed: () => Effect.fail(new NoModel({ reason: 'busy' })),
      }),
    )

  /** a question of the round as a model is told of it */
  const told = (
    as: Principal,
    batchId: string,
    asked: Asked,
  ): Effect.Effect<QuestionAsked, BatchNotFound | ItemNotFound | AccessDenied, Scoring> =>
    'config' in asked
      ? items.describe(as.tenantId, batchId, asked, as)
      : Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          const question = yield* claims.question(as.tenantId, batchId, asked.itemId)
          return question ?? (yield* new ItemNotFound())
        })

  /** and somebody to ask about it */
  const asking = <A>(
    as: Principal,
    batchId: string,
    written: Asked,
    ask: (
      question: QuestionAsked,
      model: Asking,
    ) => Effect.Effect<A, Refusal | QueryFailed, Orm | LlmFeatures>,
  ) =>
    Effect.flatMap(told(as, batchId, written), (question) =>
      withDb(
        Effect.andThen(
          rounds.requireManage(as.tenantId, batchId, as),
          ask(
            question,
            askingOf(llm, {
              tenantId: as.tenantId,
              subject: written.itemId ?? batchId,
              waitedFor: true,
            }),
          ),
        ),
      ),
    )

  /** what the round may go by that says something of the question, or of one of its fields */
  const searched = Effect.fnUntraced(function* (
    as: Principal,
    batchId: string,
    questions: readonly string[],
    ask: Asking,
  ) {
    const editions = yield* reach.usableFor(as, batchId)
    const orders = yield* Effect.forEach(
      questions,
      (question) => findClauses({ tenantId: as.tenantId, editions, question, most: READ, ask }),
      { concurrency: 3 },
    )
    const found = joinedOrders(
      orders.map((order) => order.map((one) => ({ ...one, id: one.clauseId }))),
    ).slice(0, READ)
    return yield* quoted(
      as.tenantId,
      found.map(({ clauseId }) => clauseId),
    )
  })

  return {
    related: Effect.fn('Library.related')((as, batchId, written) =>
      asking(as, batchId, written, (question, ask) =>
        Effect.gen(function* () {
          const clauses = yield* searched(
            as,
            batchId,
            [
              [question.title, question.guidance, question.rule].filter(Boolean).join(' '),
              ...question.fields
                .slice(0, FIELDS)
                .map(
                  ({ key, schema }) => `${question.title} ${displayTitle(schema, key, 'zh-CN')}`,
                ),
            ],
            ask,
          )
          if (clauses.length === 0) return []
          const picked = yield* answered(
            relatedClauses(ask, question, clauses, yield* promptWords(as.tenantId)),
          )
          const byId = new Map(clauses.map((clause) => [clause.id, clause]))
          return picked.map(({ clause, about }) => ({ ...byId.get(clause.id)!, about }))
        }),
      ),
    ),

    draftPoints: Effect.fn('Library.draftPoints')((as, batchId, { question: written, ...input }) =>
      asking(as, batchId, written, (question, ask) =>
        Effect.gen(function* () {
          const clauses = (yield* named(as, batchId, input.clauseIds)).map(
            ({ charterId, charter, ...clause }): FoundClause => ({
              ...saidIn(clause),
              charterId,
              charter,
            }),
          )
          // what the whole round is judged by is judged by here as well
          const all = (yield* pointsOf(as.tenantId, batchId)).flatMap(({ itemId, text }) =>
            itemId === null ? [text] : [],
          )
          const drafts = yield* answered(
            draftedPoints(
              ask,
              question,
              clauses,
              [...all, ...input.known],
              yield* promptWords(as.tenantId),
            ),
          )
          const byId = new Map(clauses.map((clause) => [clause.id, clause]))
          return {
            ...drafts,
            points: drafts.points.map(({ from, ...point }) => ({
              ...point,
              from: from.flatMap((id) => byId.get(id) ?? []),
            })),
          }
        }),
      ),
    ),
  }
}
