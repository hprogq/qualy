import { Effect, Result } from 'effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable } from '@qualy/api-kit/schema'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AdministrativeRecordFilesNotShareable,
  AdministrativeRecordNotFound,
  AdministrativeRecordRefused,
  AdministrativeRecordTargetsChanged,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { itemOf, revisionOf as itemRevisionOf } from '../item/db.ts'
import { opensTo } from '../item/channels.ts'
import { fillBoundEvidence } from '../scoring/bound-evidence.ts'
import { ScoringRuntimeCatalog, type BatchContext, type ItemTypeDriver } from '../plugin.ts'
import type { ActionDecision } from '../administrative-import/deps.ts'
import {
  mapEvaluationFailure,
  mapRuntimeFailure,
  proveSettlements,
} from '../scoring/failure-boundary.ts'
import { evaluateRecognition } from '../scoring/evaluate.ts'
import { formatAmount } from '../scoring/builtins.ts'
import { canonicalRecognition, judgeRecognition } from '../scoring/recognition.ts'
import { frozenCalculatorOf } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { provenRecognition } from '../scoring/proven-recognition.ts'
import {
  recordAdministrativeEntriesTx,
  voidAdministrativeEntryTx,
} from '../entry/administrative-write.ts'
import { bindCitedAttachments, type CitedAttachmentStorage } from '../entry/bind-attachments.ts'
import { announce } from '../live/events.ts'
import { effectiveEntryCounts } from '../administrative-import/db.ts'
import { entryRefusalOf, NOTHING_HELD } from '../entry/limit.ts'
import { refreshEntryStatistics, STATISTICS_REFRESH_AT } from '../entry/db.ts'
import { lockBatch, oneBatch } from '../batch/db.ts'
import { resolveRecordTargets } from '../roster/db.ts'
import {
  eventsOfOperation,
  operationRowsPage,
  insertRecordOperation,
  insertRecordOperationEvent,
  insertRecordOperationRows,
  operationOf,
  operationOfPress,
  operationsOfBatchPage,
  reversalCandidatesOfOperation,
  standingOfOperations,
} from './db.ts'
import { dieQuery } from '../server/context.ts'
import type { AttachmentRef } from '../plugin.ts'
import { BadRequest } from '@qualy/api-kit/schema'

// One administrative finding, settled on a group of people.
//
// The shape of the act, before any of it is written. Choosing is done
// against this round's own roster (§32.78), so what comes back here is
// already the population the caller may act on; what this adds is everything
// that can still refuse a particular person, and the one hash that says
// which people were confirmed.
//
// Two kinds of refusal, and they are not interchangeable. Something wrong
// with the ACT - a question that moved, a round closed, a determination the
// calculator will not take - refuses the whole thing, because no subset of
// the people fixes it. Something wrong with a PERSON - already at their
// limit for this question, the recorder themselves - is listed, and the
// caller may drop them and go on. Letting the first kind be dropped
// person-by-person would let somebody grind an invalid act through one
// exclusion at a time.
//
// The arithmetic is proven once. Every person here gets the same
// determination, so there is one thing to prove, and it is proven before a
// transaction rather than inside one.

/**
 * How many of an act's people one read carries.
 *
 * The rows are keyed by participant, which is what `operationRowsPage`
 * resumes on, so the next page needs nothing but the last one's id.
 */
const ACT_ROWS_PAGE = 200

const actRowsFingerprint = (operationId: string) =>
  `assessment.administrative-record-rows:${operationId}`

/**
 * Where a page of one act's people resumes.
 *
 * The cursor is client-held and ends up compared as a uuid, so it is read
 * the way every other page is read: bound to the act it came from, and
 * refused as a bad request when it is not a key of that shape.
 */
export const actRowsCursor = (operationId: string, participantId: string) =>
  encodeQueryCursor(actRowsFingerprint(operationId), [participantId])

/** how the targets were chosen; history once the act is written */
export type RecordTarget =
  | { readonly kind: 'people'; readonly participantIds: readonly string[] }
  | {
      readonly kind: 'organization'
      readonly orgNodeIds: readonly string[]
      readonly userTypeIds: readonly string[]
    }

/** a person this act cannot reach, and why */
export interface RecordTargetBlocker {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly reason: string
}

export interface AdministrativeRecordPreview {
  readonly item: { readonly id: string; readonly title: string; readonly revisionId: string }
  /** how many the selection found before anything was refused */
  readonly requestedCount: number
  /** how many would be recorded if the blocked are dropped */
  readonly eligibleCount: number
  readonly blocked: readonly RecordTargetBlocker[]
  /**
   * The identity of the set the caller is being shown.
   *
   * A count cannot do this job: `A B C D` and `B C D E` are both four, and
   * only one of them is what somebody looked at. Hashing the sorted ids
   * makes the confirmation name the people rather than the number, and it
   * needs nothing stored - the set is recomputed at commit and compared.
   */
  readonly targetFingerprint: string
}

export interface AdministrativeRecordDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** the recording authority and the phase gate, asked once per act */
  readonly recordGate: (
    principal: Principal,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<(participantId: string) => ActionDecision, BatchNotFound>
  readonly holdsRecord: (
    tenantId: string,
    batchId: string,
    userId: string,
  ) => Effect.Effect<boolean>
  readonly itemTypes: ReadonlyMap<string, ItemTypeDriver>
  readonly parseRange: (text: string) => { start: string; end: string }
  /**
   * Storage's two doors, so a finding's file crosses into storage in the same
   * transaction that writes the finding. A door that writes a revision and
   * skips this leaves the file staged, and the staged sweep deletes the bytes
   * out from under the row that cites them.
   */
  readonly storage: CitedAttachmentStorage
}

/**
 * How many people one act may reach.
 *
 * Not a page size - the whole point is that the set is settled in one go -
 * but an act that would touch tens of thousands of people is a mistake being
 * made, not a batch being recorded, and it should be refused while it is
 * still arithmetic.
 */
export const MAX_RECORD_TARGETS = 5000

export interface AdministrativeRecordInput {
  readonly itemId: string
  readonly expectedItemRevisionId?: string
  readonly target: RecordTarget
  /** people the caller has knowingly dropped from the act */
  readonly excludedParticipantIds?: readonly string[]
  readonly payload: Record<string, unknown>
  readonly recognition?: { readonly values: Record<string, unknown> }
  readonly basis: string
}

/** the same act, confirmed: on whom it was seen to land, and by which press */
export interface AdministrativeRecordCommit extends AdministrativeRecordInput {
  readonly expectedTargetFingerprint: string
  /**
   * The press this act comes of, minted by the screen that confirmed it.
   *
   * The fingerprint says the same PEOPLE were confirmed, which a first press
   * succeeding does not change; this says it is the same PRESS.
   */
  readonly idempotencyKey: string
}

/** the id set, spelled one way, so the same people always hash the same */
export const fingerprintOf = (participantIds: readonly string[]): string =>
  hashCanonicalJson([...participantIds].sort())

export interface AdministrativeRecordMethods {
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
  /** the act itself, all of it or none of it */
  readonly recordAdministrativeBatch: (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordCommit,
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
  /** the acts of one round, newest first, with what each comes to now */
  readonly listAdministrativeRecords: (
    tenantId: string,
    batchId: string,
    filter: { page?: number; limit: number },
    as: Principal,
  ) => Effect.Effect<
    {
      items: readonly {
        id: string
        itemId: string
        itemTitle: string
        targetKind: string
        targetSpec: Record<string, unknown>
        recordedCount: number
        voidedCount: number
        actorName: string | null
        createdAt: string
      }[]
      total: number
      page: number
      pageSize: number
    },
    AccessDenied
  >
  /** one act, what it came to, and what has been done to it */
  readonly getAdministrativeRecord: (
    tenantId: string,
    operationId: string,
    as: Principal,
    /** where the list of people resumes; an act may name thousands */
    rowsCursor?: string,
  ) => Effect.Effect<
    {
      id: string
      batchId: string
      itemId: string
      itemTitle: string
      itemRevisionId: string
      targetKind: string
      targetSpec: Record<string, unknown>
      actorId: string | null
      actorName: string | null
      recordedCount: number
      voidedCount: number
      createdAt: string
      rowsNextCursor: string | null
      rows: readonly {
        entryId: string
        participantId: string
        displayName: string
        businessNo: string | null
        status: string
      }[]
      events: readonly {
        id: string
        kind: string
        reason: string | null
        affectedCount: number
        actorName: string | null
        createdAt: string
      }[]
    },
    AdministrativeRecordNotFound | BadRequest
  >
  /** taking a whole act back, along the rows it actually wrote */
  readonly reverseAdministrativeRecord: (
    tenantId: string,
    operationId: string,
    input: { reason: string },
    as: Principal,
  ) => Effect.Effect<
    { affectedCount: number },
    AdministrativeRecordNotFound | BatchReadOnly | EntryActionRefused | AdministrativeRecordRefused
  >
}

export const makeAdministrativeRecordMethods = (
  deps: AdministrativeRecordDeps,
): AdministrativeRecordMethods => {
  const withDb = <A, E, R>(effect: Effect.Effect<A, E, R>) => dieQuery(deps.withDb(effect))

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

  /**
   * The act, written - all of it or none of it.
   *
   * Everything the preview decided is decided again here, because between
   * looking and pressing somebody can join the round, leave it, reach their
   * limit, or close the phase. Two different things are being checked and
   * they are not interchangeable:
   *
   * The fingerprint asks whether these are the same PEOPLE that were
   * confirmed. It is compared against the set resolved now, minus whoever
   * the caller knowingly dropped - which is why the exclusions travel with
   * the request. Without them the server could not tell a person the caller
   * removed from a person the roster removed, and a target that stopped
   * being blocked would quietly rejoin an act nobody confirmed them into.
   *
   * The per-person checks ask whether those people can still be recorded on
   * NOW. A set that is unchanged but no longer writable fails here rather
   * than at the hash, and fails whole: a partial act would leave the
   * recorder unable to say which half happened.
   */
  const record = Effect.fn('Assessment.recordAdministrativeBatch')(function* (
    tenantId: string,
    batchId: string,
    input: AdministrativeRecordCommit,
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
          const found = yield* withDb(
            resolveRecordTargets(
              tenantId,
              batchId,
              input.target,
              { userId: as.userId, permissionCode: 'assessment.entry.record' },
              MAX_RECORD_TARGETS + 1,
            ),
          )
          // The ceiling is about the selection, so it is tested on what the
          // selection found. Tested after the exclusions instead, a larger
          // population simply came back cut off at the query's own limit and the
          // act settled on whoever happened to sort first - which is a silent
          // truncation dressed as a confirmed set.
          if (found.length > MAX_RECORD_TARGETS) {
            return yield* new AdministrativeRecordRefused({
              blocked: [{ participantId: '', reason: 'too-many-targets' }],
            })
          }
          const dropped = new Set(input.excludedParticipantIds ?? [])
          const targets = found.filter((one) => !dropped.has(one.id))
          const fingerprint = fingerprintOf(targets.map((one) => one.id))
          if (fingerprint !== input.expectedTargetFingerprint) {
            return yield* new AdministrativeRecordTargetsChanged({
              expected: input.expectedTargetFingerprint,
              actual: fingerprint,
              actualCount: targets.length,
            })
          }
          // one finding, one file, one entry: sharing an attachment across facts
          // is what §5.14 refuses, and this is the one door that could have done it
          if (shape.files.length > 0 && targets.length > 1) {
            return yield* new AdministrativeRecordFilesNotShareable({ targetCount: targets.length })
          }
          const gate = yield* deps.recordGate(as, batchId, shape.item.id)

          const held = yield* effectiveEntryCounts({
            tenantId,
            itemId: shape.item.id,
            participantIds: targets.map((one) => one.id),
          })
          const refused: { participantId: string; reason: string }[] = []
          for (const person of targets) {
            if (person.userId === as.userId) {
              refused.push({ participantId: person.id, reason: 'self-record-refused' })
              continue
            }
            const admitted = gate(person.id)
            if (!admitted.allowed) {
              refused.push({ participantId: person.id, reason: admitted.reason })
              continue
            }
            const full = entryRefusalOf(
              current.maxEntries,
              held.get(person.id) ?? NOTHING_HELD,
              'administrative',
            )
            if (full !== null) refused.push({ participantId: person.id, reason: full })
          }
          // one refusal and the transaction carries nothing: the act was
          // confirmed as a whole, so it happens as a whole
          if (refused.length > 0)
            return yield* new AdministrativeRecordRefused({ blocked: refused })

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
              participantId: person.id,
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
            participantId: person.id,
            entryId: entries[index]!.entryId,
          }))

          const operationId = yield* insertRecordOperation({
            tenantId,
            batchId,
            idempotencyKey: input.idempotencyKey,
            itemId: shape.item.id,
            itemRevisionId: shape.revision.id,
            targetKind: input.target.kind,
            // history, never resolved again - what it says is how these
            // people were found, not who the act applies to
            targetSpec:
              input.target.kind === 'people'
                ? { participantIds: [...input.target.participantIds] }
                : {
                    orgNodeIds: [...input.target.orgNodeIds],
                    userTypeIds: [...input.target.userTypeIds],
                  },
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

  /**
   * Taking a whole act back.
   *
   * It walks the rows this act actually wrote - never the selection that
   * found them. Resolving "class 1" again a month later would withdraw
   * findings from people who transferred in since and leave alone the ones
   * who left, which is precisely backwards (§32.78).
   *
   * All or nothing, with one exception that is not one: findings already
   * withdrawn singly are simply not candidates, exactly as an import's
   * reversal treats them. Everything still standing goes together or not at
   * all, and the authority asked is the authority of whoever is pressing
   * now, not of whoever recorded.
   */
  const reverse = Effect.fn('Assessment.reverseAdministrativeRecord')(function* (
    tenantId: string,
    operationId: string,
    input: { reason: string },
    as: Principal,
  ) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const act = yield* operationOf(tenantId, operationId)
          if (act === null) return yield* new AdministrativeRecordNotFound()
          const locked = yield* lockBatch(tenantId, act.batchId, as)
          if (!locked) return yield* new AdministrativeRecordNotFound()
          if (!(yield* deps.holdsRecord(tenantId, act.batchId, as.userId))) {
            return yield* new AdministrativeRecordNotFound()
          }
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          const reason = input.reason.trim()
          if (reason === '') {
            return yield* new EntryActionRefused({ action: 'abandon', reason: 'reason-required' })
          }

          const linked = yield* reversalCandidatesOfOperation(tenantId, operationId, {
            batchId: act.batchId,
            userId: as.userId,
          })
          const candidates = linked.filter((one) => one.status !== 'voided')
          // withdrawn one by one already, or withdrawn whole before: there is
          // nothing left to say, and saying nothing is not an event
          if (candidates.length === 0) return { affectedCount: 0 }

          const gate = yield* deps
            .recordGate(as, act.batchId, act.itemId)
            .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
          const refused: { participantId: string; reason: string }[] = []
          for (const one of candidates) {
            if (one.source !== 'record' && one.source !== 'import') {
              refused.push({ participantId: one.participantId, reason: 'entry-not-abandonable' })
              continue
            }
            if (!one.reached) {
              refused.push({ participantId: one.participantId, reason: 'participant-out-of-scope' })
              continue
            }
            if (one.participantUserId === as.userId) {
              refused.push({ participantId: one.participantId, reason: 'self-record-refused' })
              continue
            }
            const decision = gate(one.participantId)
            if (!decision.allowed) {
              refused.push({ participantId: one.participantId, reason: decision.reason })
            }
          }
          if (refused.length > 0)
            return yield* new AdministrativeRecordRefused({ blocked: refused })

          let cancelledReview = false
          for (const one of candidates) {
            const withdrawn = yield* voidAdministrativeEntryTx({
              tenantId,
              entryId: one.entryId,
              status: one.status,
              currentReviewInstanceId: one.currentReviewInstanceId,
              actorUserId: as.userId,
              reason,
            })
            if (!withdrawn.voided) {
              return yield* new AdministrativeRecordRefused({
                blocked: [{ participantId: one.participantId, reason: 'entry-not-abandonable' }],
              })
            }
            cancelledReview = cancelledReview || withdrawn.cancelledReview
          }
          // each entry's own event already says it was withdrawn; this is the
          // one line saying it was this act being taken back
          yield* insertRecordOperationEvent({
            tenantId,
            operationId,
            kind: 'reversed',
            actorId: as.userId,
            reason,
            affectedCount: candidates.length,
          })
          yield* announce(tenantId, act.batchId, [
            { kind: 'entries-changed' },
            { kind: 'result-changed' },
            ...(cancelledReview
              ? ([{ kind: 'review-inbox-changed' }, { kind: 'review-instance-changed' }] as const)
              : []),
          ])
          return { affectedCount: candidates.length }
        }),
      ),
    )
  })

  /** the acts of one round, newest first, with what each comes to now */
  const list = Effect.fn('Assessment.listAdministrativeRecords')(function* (
    tenantId: string,
    batchId: string,
    filter: { page?: number; limit: number },
    as: Principal,
  ) {
    if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId))) {
      return yield* new AccessDenied({ reason: 'assessment.entry.record' })
    }
    const { items, ...pagination } = yield* withDb(
      operationsOfBatchPage({ tenantId, batchId, page: filter.page ?? 1, limit: filter.limit }),
    )
    const rows = items as unknown as Record<string, unknown>[]
    const standing = yield* withDb(
      standingOfOperations(
        tenantId,
        rows.map((row) => String(row['id'])),
      ),
    )
    return {
      ...pagination,
      items: rows.map((row) => ({
        id: String(row['id']),
        itemId: String(row['itemId']),
        itemTitle: String(row['itemTitle'] ?? ''),
        targetKind: String(row['targetKind']),
        targetSpec: row['targetSpec'] as Record<string, unknown>,
        recordedCount: Number(row['recordedCount'] ?? 0),
        voidedCount: standing.get(String(row['id']))?.voided ?? 0,
        actorName: row['actorName'] == null ? null : String(row['actorName']),
        createdAt: String(row['createdAtText']),
      })),
    }
  })

  /** one act, what it came to, and what has been done to it */
  const detail = Effect.fn('Assessment.administrativeRecordDetail')(function* (
    tenantId: string,
    operationId: string,
    as: Principal,
    rowsCursor?: string,
  ) {
    const act = yield* withDb(operationOf(tenantId, operationId))
    if (act === null) return yield* new AdministrativeRecordNotFound()
    if (!(yield* deps.holdsRecord(tenantId, act.batchId, as.userId))) {
      return yield* new AdministrativeRecordNotFound()
    }
    const rowsAfter = readQueryCursor(rowsCursor, actRowsFingerprint(operationId), ['uuid'])
    if (rowsAfter === null) return yield* cursorUnusable()
    const standing = yield* withDb(standingOfOperations(tenantId, [operationId]))
    const events = (yield* withDb(eventsOfOperation(tenantId, operationId))) as unknown as Record<
      string,
      unknown
    >[]
    // the question it settled, and the people it reached: a detail that says
    // only how many there were is a receipt, not a record
    const item = yield* withDb(itemOf(tenantId, act.itemId))
    // A page, and it says whether there is another. An act may name
    // thousands of people, and taking the first five hundred in silence made
    // the detail a receipt rather than a record - a reader had no way to
    // know the list in front of them was not the act.
    const found = (yield* withDb(
      operationRowsPage({
        tenantId,
        operationId,
        limit: ACT_ROWS_PAGE + 1,
        ...(rowsAfter === undefined ? {} : { after: rowsAfter[0]! }),
        // holding the permission in this round is what let the act be opened
        // at all; which of its people may be named is a separate question,
        // and these rows carry names and student numbers
        reach: {
          batchId: act.batchId,
          userId: as.userId,
          permissionCode: 'assessment.entry.record',
        },
      }),
    )) as unknown as Record<string, unknown>[]
    const rows = found.slice(0, ACT_ROWS_PAGE)
    const lastRow = rows[rows.length - 1]
    return {
      ...act,
      itemTitle: item?.title ?? '',
      voidedCount: standing.get(operationId)?.voided ?? 0,
      rowsNextCursor:
        found.length > ACT_ROWS_PAGE && lastRow !== undefined
          ? actRowsCursor(operationId, String(lastRow['participantId']))
          : null,
      rows: rows.map((row) => ({
        entryId: String(row['entryId']),
        participantId: String(row['participantId']),
        displayName: String(row['displayName'] ?? ''),
        businessNo: row['businessNo'] == null ? null : String(row['businessNo']),
        status: String(row['status']),
      })),
      events: events.map((row) => ({
        id: String(row['id']),
        kind: String(row['kind']),
        reason: row['reason'] == null ? null : String(row['reason']),
        affectedCount: Number(row['affectedCount'] ?? 0),
        actorName: row['actorName'] == null ? null : String(row['actorName']),
        createdAt: String(row['createdAtText']),
      })),
    }
  })

  return {
    previewAdministrativeRecord: preview,
    previewRecordDetermination: previewDetermination,
    recordAdministrativeBatch: record,
    listAdministrativeRecords: list,
    getAdministrativeRecord: detail,
    reverseAdministrativeRecord: reverse,
  }
}
