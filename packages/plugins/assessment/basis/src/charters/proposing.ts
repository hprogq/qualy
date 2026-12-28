import { Effect } from 'effect'
import type { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import {
  type AssessmentClaims,
  type AssessmentConfigurationAccess,
  promptWords,
} from '@qualy/plugin-assessment/plugin'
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
import { boundClauses, type FoundClause, quoted } from './binding.ts'
import type { LibraryContext } from './context.ts'
import type { RoundReach } from './round-reach.ts'

// What a model proposes to whoever runs a round: the clauses a question is
// judged by, found among everything the round may go by, and the points that
// follow from those it goes by already.

export interface RelatedClause extends FoundClause {
  readonly about: About
}

type Refusal = BatchNotFound | ItemNotFound | AccessDenied | NoModel

export interface ProposingMethods {
  readonly related: (
    as: Principal,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<readonly RelatedClause[], Refusal>
  readonly draftPoints: (
    as: Principal,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<
    Omit<PointDrafts, 'points'> & {
      readonly points: readonly (Omit<PointDraft, 'from'> & {
        readonly from: readonly FoundClause[]
      })[]
    },
    Refusal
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
  claims: AssessmentClaims['Service'],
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

  const askedOf = Effect.fnUntraced(function* (as: Principal, batchId: string, itemId: string) {
    yield* rounds.requireManage(as.tenantId, batchId, as)
    yield* reach.requireItem(as, batchId, itemId)
    return {
      question: yield* claims.question(as.tenantId, batchId, itemId),
      ask: askingOf(llm, { tenantId: as.tenantId, subject: itemId, waitedFor: true }),
    }
  })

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
    related: Effect.fn('Library.related')((as, batchId, itemId) =>
      withDb(
        Effect.gen(function* () {
          const { question, ask } = yield* askedOf(as, batchId, itemId)
          if (question === null) return []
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

    draftPoints: Effect.fn('Library.draftPoints')((as, batchId, itemId) =>
      withDb(
        Effect.gen(function* () {
          const { question, ask } = yield* askedOf(as, batchId, itemId)
          if (question === null) return { points: [], questions: [] }
          const clauses = yield* boundClauses(as.tenantId, batchId, itemId)
          const known = yield* pointsOf(as.tenantId, batchId, itemId)
          const drafts = yield* answered(
            draftedPoints(
              ask,
              question,
              clauses,
              known.map(({ text }) => text),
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
