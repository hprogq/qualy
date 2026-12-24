import { Effect, Result } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { effectiveEntryCounts } from '../administrative-import/db.ts'
import { oneBatch } from '../batch/db.ts'
import { entryRefusalOf, NOTHING_HELD } from '../entry/limit.ts'
import {
  AdministrativeRecordRefused,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { itemOf, revisionOf as itemRevisionOf } from '../item/db.ts'
import { type AttachmentRef, ScoringRuntimeCatalog } from '../plugin.ts'
import { resolveRecordTargets } from '../roster/db.ts'
import { formatAmount } from '../scoring/builtins.ts'
import { evaluateRecognition } from '../scoring/evaluate.ts'
import {
  mapEvaluationFailure,
  mapRuntimeFailure,
  proveSettlements,
} from '../scoring/failure-boundary.ts'
import { frozenCalculatorOf } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { canonicalRecognition, judgeRecognition } from '../scoring/recognition.ts'
import { recordDb, type RecordJudging } from './judging.ts'
import {
  type AdministrativeRecordDeps,
  type AdministrativeRecordInput,
  type AdministrativeRecordPreview,
  fingerprintOf,
  MAX_RECORD_TARGETS,
  type RecordTargetBlocker,
} from './model.ts'

// A record looked at before it is made.

export interface RecordPreview {
  /** who one bulk administrative act would reach, and what would refuse it */
  readonly previewAdministrativeRecord: (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordInput,
    as: Principal,
  ) => Effect.Effect<
    AdministrativeRecordPreview & { files: readonly AttachmentRef[] },
    | BatchNotFound
    | BatchReadOnly
    | AccessDenied
    | ItemNotFound
    | ItemRevisionConflict
    | DeterminationRefused
    | EntryPayloadInvalid
    // a selection past the ceiling is refused here too, so a reader is
    // never shown a set the write would then refuse
    | AdministrativeRecordRefused
    | ScoringUnavailable,
    ScoringRuntimeCatalog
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

export const makeRecordPreview = (
  deps: AdministrativeRecordDeps,
  { shapeOf }: RecordJudging,
): RecordPreview => {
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

  const preview = Effect.fn('Assessment.previewAdministrativeRecord')(function* (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordInput,
    as: Principal,
  ) {
    const runtime = yield* ScoringRuntimeCatalog
    const shape = yield* shapeOf(tenantId, batchId, input, as)

    // the arithmetic, proven before anything could be written and exactly
    // once: every person here gets the same determination
    const proven = yield* proveSettlements(
      runtime,
      {
        tenantId,
        batchId,
        itemId: shape.item.id,
        revisionId: shape.revision.id,
        plan: shape.plan,
      },
      [shape.determination],
    )
    const answer = proven.get(hashCanonicalJson(shape.determination))
    if (answer !== undefined && 'refused' in answer) {
      return yield* new DeterminationRefused({
        itemId: shape.item.id,
        reason: answer.refused.reason,
      })
    }

    const found = yield* withDb(
      resolveRecordTargets(
        tenantId,
        batchId,
        input.target,
        { userId: as.userId, permissionCode: 'assessment.entry.record' },
        MAX_RECORD_TARGETS + 1,
      ),
    )
    // the same ceiling the write applies, and on the same thing: what the
    // selection found. A reader must not be shown a set the write will then
    // refuse, nor one quietly cut off at the query's own limit.
    if (found.length > MAX_RECORD_TARGETS) {
      return yield* new AdministrativeRecordRefused({
        blocked: [{ participantId: '', reason: 'too-many-targets' }],
      })
    }
    const dropped = new Set(input.excludedParticipantIds ?? [])
    const considered = found.filter((one) => !dropped.has(one.id))

    const gate = yield* deps.recordGate(as, batchId, shape.item.id)
    const held = yield* withDb(
      effectiveEntryCounts({
        tenantId,
        itemId: shape.item.id,
        participantIds: considered.map((one) => one.id),
      }),
    )

    const blocked: RecordTargetBlocker[] = []
    const eligible: string[] = []
    for (const person of considered) {
      const why = (reason: string) =>
        blocked.push({
          participantId: person.id,
          userId: person.userId,
          displayName: person.displayName,
          businessNo: person.businessNo,
          reason,
        })
      // a registrar who is also on the roster must not hand themselves a
      // finding nobody reviewed - the same rule one-at-a-time recording has
      if (person.userId === as.userId) {
        why('self-record-refused')
        continue
      }
      const admitted = gate(person.id)
      if (!admitted.allowed) {
        why(admitted.reason)
        continue
      }
      const full = entryRefusalOf(
        shape.item.maxEntries,
        held.get(person.id) ?? NOTHING_HELD,
        'administrative',
      )
      if (full !== null) {
        why(full)
        continue
      }
      eligible.push(person.id)
    }

    return {
      item: { id: shape.item.id, title: shape.item.title, revisionId: shape.revision.id },
      requestedCount: considered.length,
      eligibleCount: eligible.length,
      blocked,
      targetFingerprint: fingerprintOf(eligible),
      /** the caller's business, not the wire's: used by the write */
      files: shape.files,
    }
  })

  return {
    previewAdministrativeRecord: preview,

    previewRecordDetermination: previewDetermination,
  }
}
