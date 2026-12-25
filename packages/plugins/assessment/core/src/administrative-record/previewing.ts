import { Effect, Result } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import {
  AdministrativeRecordRefused,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  ItemNotFound,
  ScoringUnavailable,
} from '../errors.ts'
import { itemOf, revisionOf as itemRevisionOf } from '../item/db.ts'
import { chosenOf } from '../office/targets.ts'
import type { ChosenPeople } from '../roster/chosen.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { formatAmount } from '../scoring/builtins.ts'
import { evaluateRecognition } from '../scoring/evaluate.ts'
import { mapEvaluationFailure, mapRuntimeFailure } from '../scoring/failure-boundary.ts'
import { frozenCalculatorOf } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { canonicalRecognition, judgeRecognition } from '../scoring/recognition.ts'
import { recordDb } from './judging.ts'
import { type AdministrativeRecordDeps, MAX_RECORD_TARGETS, type TargetsSeen } from './model.ts'

// A record looked at before it is made.

export interface RecordPreview {
  /** whom an act would be about, before anything of it is written */
  readonly previewRecordTargets: (
    tenantId: string,
    batchId: string,
    input: { readonly itemId: string; readonly target: ChosenPeople },
    as: Principal,
  ) => Effect.Effect<
    TargetsSeen,
    BatchNotFound | BatchReadOnly | AccessDenied | ItemNotFound | AdministrativeRecordRefused
  >
  /** what a determination being composed would score, before anything is written */
  readonly previewRecordDetermination: (
    tenantId: string,
    batchId: string,
    itemId: string,
    values: unknown,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly issues: readonly { readonly recognitionId: string; readonly reason: string }[]
      readonly amount: string | null
      readonly refusal: string | null
    },
    BatchNotFound | AccessDenied | ItemNotFound | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
}

/** a set past what one act takes is refused before it is shown to anybody, and again where it is written */
export const notTooMany = (people: number) =>
  people > MAX_RECORD_TARGETS
    ? Effect.fail(
        new AdministrativeRecordRefused({
          blocked: [{ participantId: '', reason: 'too-many-targets' }],
        }),
      )
    : Effect.void

export const makeRecordPreview = (deps: AdministrativeRecordDeps): RecordPreview => {
  const withDb = recordDb(deps)

  /**
   * What a determination being composed would score, asked while it is typed.
   *
   * The same judgement the act itself makes, over the item alone: no targets,
   * no filing, nothing written. It exists so a refusal from the formula and a
   * value the contract will not take are met where they can still be
   * corrected - the office used to meet both on the press that files the act
   * for everybody at once.
   */
  const previewDetermination = Effect.fn('Assessment.previewRecordDetermination')(function* (
    tenantId: string,
    batchId: string,
    itemId: string,
    values: unknown,
    as: Principal,
  ) {
    const runtime = yield* ScoringRuntimeCatalog
    const site = yield* withDb(
      Effect.gen(function* () {
        const batch = yield* oneBatch(tenantId, batchId)
        if (!batch) return yield* new BatchNotFound()
        if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
          return yield* new AccessDenied({ reason: 'assessment.entry.record' })
        }
        const item = yield* itemOf(tenantId, itemId)
        if (item === null || item.batchId !== batchId || item.currentRevisionId === null) {
          return yield* new ItemNotFound()
        }
        const revision = yield* itemRevisionOf(tenantId, item.currentRevisionId)
        if (revision === null) return yield* new ItemNotFound()
        return { batch, item, revision, plan: yield* Effect.orDie(readScoringPlan(revision)) }
      }),
    )
    const wrong = judgeRecognition(
      site.plan.recognitionSchemas,
      values,
      deps.parseRange(String(site.batch.materialRange)),
    )
    if (wrong.length > 0) {
      return {
        issues: wrong.map((issue) => ({
          recognitionId: issue.recognitionId,
          reason: issue.reason,
        })),
        amount: null,
        refusal: null,
      }
    }
    const candidate = canonicalRecognition(
      site.plan.recognitionSchemas,
      values as Record<string, unknown>,
    )
    const where = { tenantId, batchId, itemId: site.item.id, plan: site.plan }
    const prepared = yield* runtime
      .prepare(site.plan.calculator.ref, frozenCalculatorOf(site.plan), { tenantId, batchId })
      .pipe(Effect.catch((error) => mapRuntimeFailure('settlement', where, error)))
    const evaluated = yield* Effect.result(
      evaluateRecognition(prepared, {
        itemId: site.item.id,
        plan: site.plan,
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

  const previewTargets = Effect.fn('Assessment.previewRecordTargets')(function* (
    tenantId: string,
    batchId: string,
    input: { readonly itemId: string; readonly target: ChosenPeople },
    as: Principal,
  ) {
    const { batch, scope } = yield* deps.asking.readerOf(tenantId, batchId, as)
    if (batch.status === 'archived') return yield* new BatchReadOnly()
    const question = yield* deps.asking.questionOf(scope, input.itemId)
    const { chosen, refused, stamp } = yield* withDb(
      chosenOf(scope, question, input.target, yield* deps.recordGate(as, batchId, question.id), as),
    )
    yield* notTooMany(chosen.length)
    return { people: chosen.length, refused, stamp }
  })

  return {
    previewRecordTargets: previewTargets,

    previewRecordDetermination: previewDetermination,
  }
}
