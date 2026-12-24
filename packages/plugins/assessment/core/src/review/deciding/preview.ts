import { Effect, Result } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { DeterminationRefused, ReviewNotFound, type ScoringUnavailable } from '../../errors.ts'
import { itemOf, revisionOf } from '../../item/db.ts'
import { ScoringRuntimeCatalog } from '../../plugin.ts'
import { formatAmount } from '../../scoring/builtins.ts'
import { evaluateRecognition } from '../../scoring/evaluate.ts'
import { mapEvaluationFailure, mapRuntimeFailure } from '../../scoring/failure-boundary.ts'
import { frozenCalculatorOf } from '../../scoring/plan.ts'
import { readScoringPlan } from '../../scoring/read-plan.ts'
import {
  canonicalRecognition,
  judgeRecognition,
  type RecognitionValues,
} from '../../scoring/recognition.ts'
import { dieQuery } from '../../server/context.ts'
import { instanceOf } from '../db.ts'
import type { ReviewDeps } from '../deps.ts'
import type { ReviewStanding } from '../standing.ts'
import type { DeterminationPreview } from '../views.ts'

// What a determination would come to, before anybody decides on it.

export interface DeterminationPreviewing {
  /** the decision path's judgement of a determination, without the decision */
  readonly previewDetermination: (
    tenantId: string,
    instanceId: string,
    values: unknown,
    as: Principal,
  ) => Effect.Effect<
    DeterminationPreview,
    ReviewNotFound | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
}

export const makeDeterminationPreview = (
  deps: ReviewDeps,
  { mayRead }: ReviewStanding,
): DeterminationPreviewing => {
  const { withDb } = deps

  const previewDetermination: DeterminationPreviewing['previewDetermination'] = Effect.fn(
    'Assessment.previewDetermination',
  )(function* (tenantId, instanceId, values, as) {
    const runtime = yield* ScoringRuntimeCatalog
    // Only whoever may decide gets an answer: the preview is the decision
    // path's judgement, and a reader who could not decide learns nothing
    // from it - not even that there is something here to judge.
    const site = yield* dieQuery(
      withDb(
        Effect.gen(function* () {
          const row = yield* instanceOf(tenantId, instanceId)
          if (row === null) return yield* new ReviewNotFound()
          const judge = yield* mayRead(tenantId, row, as)
          if (!judge) return yield* new ReviewNotFound()
          // judged under the contract the round opened under, scored by
          // the question as it stands today: exactly what the decision does
          const contract = yield* revisionOf(tenantId, row.recognitionRevisionId)
          if (contract === null) return yield* new ReviewNotFound()
          const plan = yield* Effect.orDie(readScoringPlan(contract))
          const question = yield* itemOf(tenantId, row.itemId)
          const current =
            question === null || question.currentRevisionId === null
              ? null
              : yield* revisionOf(tenantId, question.currentRevisionId)
          const livePlan =
            current === null || current.id === contract.id
              ? plan
              : yield* Effect.orDie(readScoringPlan(current))
          return { row, plan, livePlan }
        }),
      ),
    )
    const range = deps.parseRange(site.row.batchMaterialRange)
    const issues = judgeRecognition(site.plan.recognitionSchemas, values, range)
    if (issues.length > 0) return { issues, amount: null, refusal: null }
    // and held to what the question admits today, as the decision is: an
    // option switched off since the round opened would be refused there
    const narrowed =
      site.livePlan === site.plan
        ? []
        : judgeRecognition(site.livePlan.recognitionSchemas, values, range)
    if (narrowed.length > 0) return { issues: narrowed, amount: null, refusal: null }
    const candidate = canonicalRecognition(
      site.plan.recognitionSchemas,
      values as RecognitionValues,
    )
    const where = {
      tenantId,
      batchId: site.row.batchId,
      itemId: site.row.itemId,
      plan: site.livePlan,
    }
    const prepared = yield* runtime
      .prepare(site.livePlan.calculator.ref, frozenCalculatorOf(site.livePlan), {
        tenantId,
        batchId: site.row.batchId,
      })
      .pipe(Effect.catch((error) => mapRuntimeFailure('settlement', where, error)))
    const evaluated = yield* Effect.result(
      evaluateRecognition(prepared, {
        itemId: site.row.itemId,
        plan: site.livePlan,
        recognition: candidate,
      }).pipe(Effect.catch((error) => mapEvaluationFailure('settlement', where, error))),
    )
    if (Result.isSuccess(evaluated)) {
      return { issues: [], amount: formatAmount(evaluated.success.amount), refusal: null }
    }
    if (evaluated.failure instanceof DeterminationRefused) {
      return { issues: [], amount: null, refusal: evaluated.failure.reason }
    }
    return yield* Effect.fail(evaluated.failure)
  })

  return { previewDetermination }
}
