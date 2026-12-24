import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import {
  BatchNotFound,
  BatchReadOnly,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
} from '../errors.ts'
import { opensTo } from '../item/channels.ts'
import { itemOf, revisionOf as itemRevisionOf } from '../item/db.ts'
import type { BatchContext } from '../plugin.ts'
import { fillBoundEvidence } from '../scoring/bound-evidence.ts'
import { provenRecognition } from '../scoring/proven-recognition.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { dieQuery } from '../server/context.ts'
import type { AdministrativeRecordDeps, AdministrativeRecordInput } from './model.ts'

// What a record would determine, and whom it may be made about.

/** the database of a record's service; a query that fails is a fault of ours */
export const recordDb =
  (deps: AdministrativeRecordDeps) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    dieQuery(deps.withDb(effect))

export const makeRecordJudging = (deps: AdministrativeRecordDeps) => {
  const withDb = recordDb(deps)

  /**
   * Everything the act needs and everyone it would reach, or the reason it
   * cannot happen at all.
   *
   * Shared by the preview and the write, so the two can never disagree about
   * what a valid act is - the write asks again rather than trusting what the
   * preview said, and asking the same way is what makes that meaningful.
   */
  const shapeOf = Effect.fn('Assessment.administrativeRecord.shape')(function* (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordInput,
    as: Principal,
  ) {
    const batch = yield* withDb(oneBatch(tenantId, batchId))
    if (!batch) return yield* new BatchNotFound()
    if (batch.status === 'archived') return yield* new BatchReadOnly()
    if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
      return yield* new AccessDenied({ reason: 'assessment.entry.record' })
    }

    const item = yield* withDb(itemOf(tenantId, input.itemId))
    if (item === null || item.batchId !== batchId) return yield* new ItemNotFound()
    if (item.status !== 'active' || item.currentRevisionId === null) {
      return yield* new ItemNotFound()
    }
    if (
      input.expectedItemRevisionId !== undefined &&
      input.expectedItemRevisionId !== item.currentRevisionId
    ) {
      return yield* new ItemRevisionConflict({
        itemId: item.id,
        currentRevisionId: item.currentRevisionId,
      })
    }
    const revision = yield* withDb(itemRevisionOf(tenantId, item.currentRevisionId))
    if (revision === null || !opensTo(revision.entryChannels, 'administrative')) {
      return yield* new ItemNotFound()
    }

    const driver = deps.itemTypes.get(item.itemType)
    if (driver === undefined) return yield* new ItemNotFound()
    // the same question the single-entry door asks: a derived question is
    // worked out from other questions, so nothing is filed into it and
    // nothing may be recorded on it either
    if (driver.interaction === 'derived') return yield* new ItemNotFound()
    const context: BatchContext = { materialRange: deps.parseRange(String(batch.materialRange)) }
    const plan = yield* Effect.orDie(readScoringPlan(revision))

    // The same reading every other door does, so a payload that would be
    // refused one at a time is refused here too. The driver's own error is
    // an internal shape; on the wire this is the same refusal a single
    // filing gets, because it is the same problem.
    // a field the determination stands for is not asked of the office
    // twice: whatever it left blank is written from what it determined
    const payload =
      typeof input.payload === 'object' && input.payload !== null && !Array.isArray(input.payload)
        ? fillBoundEvidence(
            plan,
            input.payload,
            input.recognition === undefined ? {} : (input.recognition.values ?? {}),
          )
        : input.payload
    const decoded = yield* driver
      .decodePayload(revision.formConfig, payload, context)
      .pipe(
        Effect.catchTag('ASSESSMENT_ITEM_PAYLOAD_INVALID', (error) =>
          Effect.fail(new EntryPayloadInvalid({ issues: error.issues })),
        ),
      )

    // A finding settled on many people is one finding, and an attachment
    // belongs to exactly one entry (§5.14). Rather than loosen that - which
    // would make "whose file is this" unanswerable - an act carrying files
    // is refused above one person, and the screen says to record those one
    // at a time.
    // the basis is the record: an administrative fact without its document
    // reference is an assertion nobody can check, and the single-entry door
    // has refused one since the boundary landed. Act-level, because no
    // subset of the people fixes it.
    if (input.basis.trim() === '') {
      return yield* new EntryPayloadInvalid({ issues: [{ field: 'basis', reason: 'required' }] })
    }

    const files = driver.attachmentRefs(revision.formConfig, decoded)

    // judged, not merely canonicalized. Canonicalization copies through keys
    // the plan never named and leaves ill-typed ones alone, so an unjudged
    // determination either reached the scorer with a field missing - a
    // defect, answered 500 - or was stored polluted. The other two doors
    // that write determinations have always judged first.
    const determination = yield* provenRecognition(
      plan,
      input.recognition === undefined ? {} : input.recognition.values,
      context.materialRange,
    )

    return { batch, item, revision, plan, driver, payload, decoded, files, determination }
  })

  /**
   * The two judgements that depend on the round's material window, made
   * again against the window read under the lock.
   *
   * Narrowing the window is refused while a live fact falls outside it, and
   * that check can only see facts already written: an act judged against
   * the old window and written after the narrowing committed would put
   * outside it exactly what the check exists to keep out. Pure reading, no
   * calculator, so it costs nothing to do while holding the lock.
   */
  const judgedUnder = Effect.fn('Assessment.administrativeRecord.judgedUnder')(function* (
    shape: Effect.Success<ReturnType<typeof shapeOf>>,
    input: AdministrativeRecordInput,
    context: BatchContext,
  ) {
    const decoded = yield* shape.driver
      .decodePayload(shape.revision.formConfig, shape.payload, context)
      .pipe(
        Effect.catchTag('ASSESSMENT_ITEM_PAYLOAD_INVALID', (error) =>
          Effect.fail(new EntryPayloadInvalid({ issues: error.issues })),
        ),
      )
    const determination = yield* provenRecognition(
      shape.plan,
      input.recognition === undefined ? {} : input.recognition.values,
      context.materialRange,
    )
    return { decoded, determination }
  })

  return {
    shapeOf,
    judgedUnder,
  }
}

export type RecordJudging = ReturnType<typeof makeRecordJudging>
