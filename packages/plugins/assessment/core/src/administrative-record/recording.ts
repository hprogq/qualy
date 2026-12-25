import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { lockBatch, oneBatch } from '../batch/db.ts'
import { recordAdministrativeEntriesTx } from '../entry/administrative-write.ts'
import { bindCitedAttachments } from '../entry/bind-attachments.ts'
import { refreshEntryStatistics, STATISTICS_REFRESH_AT } from '../entry/db.ts'
import {
  AdministrativeRecordFilesNotShareable,
  AdministrativeRecordRefused,
  AdministrativeRecordTargetsChanged,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { itemOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { chosenOf } from '../office/targets.ts'
import { proveSettlements } from '../scoring/failure-boundary.ts'
import { insertRecordOperation, insertRecordOperationRows, operationOfPress } from './db.ts'
import { recordDb, type RecordJudging } from './judging.ts'
import type { AdministrativeRecordDeps, RecordInput } from './model.ts'
import { notTooMany } from './previewing.ts'

// Making a record.

export interface Recording {
  /** the act itself, all of it or none of it */
  readonly recordForPeople: (
    tenantId: string,
    batchId: string,
    input: RecordInput,
    as: Principal,
  ) => Effect.Effect<
    { operationId: string; recordedCount: number },
    | BatchNotFound
    | BatchReadOnly
    | AccessDenied
    | ItemNotFound
    | ItemRevisionConflict
    | DeterminationRefused
    | EntryPayloadInvalid
    | ScoringUnavailable
    | AdministrativeRecordTargetsChanged
    | AdministrativeRecordFilesNotShareable
    | AdministrativeRecordRefused,
    ScoringRuntimeCatalog
  >
}

export const makeRecording = (
  deps: AdministrativeRecordDeps,
  { shapeOf, judgedUnder }: RecordJudging,
): Recording => {
  const withDb = recordDb(deps)

  /**
   * The act, written - all of it or none of it.
   *
   * Everything the preview decided is decided again here, because between
   * looking and pressing somebody can join the round, leave it, reach their
   * limit, or close the phase.
   *
   * The stamp asks whether these are the same PEOPLE that were confirmed. It
   * is compared against whoever the choice comes to now, less whoever cannot
   * be recorded on now: somebody who reached their limit in between, or left,
   * or joined a unit that was chosen whole, makes it another set - and the
   * act fails whole, because a partial one would leave the recorder unable
   * to say which half happened.
   */
  const record = Effect.fn('Assessment.recordForPeople')(function* (
    tenantId: string,
    batchId: string,
    input: RecordInput,
    as: Principal,
  ) {
    const runtime = yield* ScoringRuntimeCatalog
    const shape = yield* shapeOf(tenantId, batchId, input, as)

    // proven outside the transaction and exactly once, as in the preview:
    // one determination reaches everybody here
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

    const written = yield* withDb(
      transaction(
        Effect.gen(function* () {
          // nothing read before the lock may be trusted: a batch can be
          // archived between the resolve and the write
          const locked = yield* lockBatch(tenantId, batchId, as)
          if (!locked) return yield* new BatchNotFound()
          if (locked.status === 'archived') return yield* new BatchReadOnly()

          // One press, one act - answered with the act it already became
          // rather than refused. Nothing else can notice the repeat: the
          // fingerprint is unchanged by the first press succeeding, and a
          // question with no per-person ceiling happily takes a second
          // finding on everybody.
          const already = yield* operationOfPress({
            tenantId,
            batchId,
            idempotencyKey: input.idempotencyKey,
          })
          if (already !== null) return { ...already, replayed: true as const }

          // The question, again, on the locked connection: a new version or
          // a withdrawal committed between the shape and the lock leaves what
          // was judged outside answering a form nobody files against any
          // more, and the scorer would read those facts with a plan that
          // does not know them. A version is immutable, so the same one
          // still means the same plan and the same proof.
          const current = yield* itemOf(tenantId, shape.item.id)
          if (current === null || current.batchId !== batchId || current.status !== 'active') {
            return yield* new ItemNotFound()
          }
          if (current.currentRevisionId !== shape.revision.id) {
            return yield* new ItemRevisionConflict({
              itemId: current.id,
              currentRevisionId: current.currentRevisionId,
            })
          }
          const window = yield* oneBatch(tenantId, batchId)
          if (window === null) return yield* new BatchNotFound()
          const judged = yield* judgedUnder(shape, input, {
            materialRange: deps.parseRange(String(window.materialRange)),
          })

          // Who may be recorded on, and whether the phase still admits the
          // act: both on the locked connection, the way the import path
          // does it. Resolved before the lock they were a judgement about a
          // moment that had already passed - an authority withdrawn in
          // between, or a phase closed, still wrote the act.
          const { scope } = yield* deps.asking.readerOf(tenantId, batchId, as)
          const question = yield* deps.asking.questionOf(scope, shape.item.id)
          const { chosen: targets, stamp } = yield* chosenOf(
            scope,
            question,
            input.target,
            yield* deps.recordGate(as, batchId, shape.item.id),
            as,
          )
          yield* notTooMany(targets.length)
          // the same people that were confirmed, or none: whoever reached
          // their limit since, or left, or joined, makes it another set
          if (stamp !== input.stamp)
            return yield* new AdministrativeRecordTargetsChanged({
              expected: input.stamp,
              actual: stamp,
              actualCount: targets.length,
            })
          if (targets.length === 0)
            return yield* new AdministrativeRecordRefused({
              blocked: [{ participantId: '', reason: 'nobody-chosen' }],
            })
          // one finding, one file, one entry: sharing an attachment across facts
          // is what §5.14 refuses, and this is the one door that could have done it
          if (shape.files.length > 0 && targets.length > 1) {
            return yield* new AdministrativeRecordFilesNotShareable({ targetCount: targets.length })
          }

          // before the first revision cites them: recordAdministrativeEntriesTx
          // writes the citation and leaves binding to its caller. Files are
          // refused above one person, so this is one entry's worth.
          yield* bindCitedAttachments(deps.storage, {
            tenantId,
            entryId: null,
            actorId: as.userId,
            refs: shape.files,
          })

          // everybody at once: the batch is locked for as long as this takes
          const entries = yield* recordAdministrativeEntriesTx(
            targets.map((person) => ({
              tenantId,
              batchId,
              itemId: shape.item.id,
              itemRevisionId: shape.revision.id,
              participantId: person.participantId,
              subjectUserId: person.userId,
              actorUserId: as.userId,
              payload: judged.decoded,
              recognition: judged.determination,
              basis: input.basis.trim(),
              // settled in the product, not brought in on a file: the
              // number of people it reached does not change that (§32.78)
              source: 'record' as const,
              attachments: shape.files,
            })),
          )
          const rows = targets.map((person, index) => ({
            participantId: person.participantId,
            entryId: entries[index]!.entryId,
          }))

          const operationId = yield* insertRecordOperation({
            tenantId,
            batchId,
            idempotencyKey: input.idempotencyKey,
            itemId: shape.item.id,
            itemRevisionId: shape.revision.id,
            // history, never resolved again - what it says is how these
            // people were found, not who the act applies to
            targetKind: (input.target.units ?? []).length === 0 ? 'people' : 'organization',
            targetSpec: { ...input.target },
            actorId: as.userId,
            recordedCount: rows.length,
          })
          yield* insertRecordOperationRows(tenantId, operationId, rows)
          // One wake-up for the whole act, not one per person: the unread
          // marks are already on each subject's own row, written as each
          // fact was, so what is left to say is "this round changed", once.
          yield* announce(tenantId, batchId, [
            { kind: 'entries-changed' },
            { kind: 'result-changed' },
          ])
          return { operationId, recordedCount: rows.length, replayed: false as const }
        }),
      ),
    )

    // many new facts at once: the planner's picture of the entry tables is
    // taken again once they are committed (entry/db.ts)
    if (!written.replayed && written.recordedCount >= STATISTICS_REFRESH_AT) {
      yield* deps
        .withDb(refreshEntryStatistics)
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning('could not refresh the entry statistics after a bulk record', cause),
          ),
        )
    }
    return { operationId: written.operationId, recordedCount: written.recordedCount }
  })

  return { recordForPeople: record }
}
