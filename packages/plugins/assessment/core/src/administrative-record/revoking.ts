import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockBatch } from '../batch/db.ts'
import { voidAdministrativeEntryTx } from '../entry/administrative-write.ts'
import {
  AdministrativeRecordNotFound,
  AdministrativeRecordRefused,
  BatchNotFound,
  BatchReadOnly,
  EntryActionRefused,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import type { ActionDecision } from '../phase/gate.ts'
import {
  insertRecordOperationEvent,
  operationOf,
  type RecordStanding,
  recordsStanding,
  reversalCandidatesOfOperation,
} from './db.ts'
import { recordDb } from './judging.ts'
import type { AdministrativeRecordDeps } from './model.ts'

// Taking back what the office recorded: some of it, or one act whole.

export interface Revoking {
  /**
   * These records taken back together, as one act. Whichever of them cannot
   * be is left as it was and told of; one taken back already is passed over.
   */
  readonly revokeRecords: (
    tenantId: string,
    batchId: string,
    input: { readonly entryIds: readonly string[]; readonly reason: string },
    as: Principal,
  ) => Effect.Effect<
    {
      readonly revoked: number
      readonly refused: readonly { readonly entryId: string; readonly why: string }[]
    },
    BatchNotFound | BatchReadOnly | AccessDenied | EntryActionRefused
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

/** why one record cannot be taken back by this reader now; null where it can */
const whyNot = (
  one: RecordStanding,
  admits: (participantId: string) => ActionDecision,
  as: Principal,
): string | null => {
  if (one.source !== 'record' && one.source !== 'import') return 'entry-not-abandonable'
  if (!one.reached) return 'participant-out-of-scope'
  if (one.participantUserId === as.userId) return 'self-record-refused'
  const decision = admits(one.participantId)
  return decision.allowed ? null : decision.reason
}

export const makeRevoking = (deps: AdministrativeRecordDeps): Revoking => {
  const withDb = recordDb(deps)
  const reasonOf = (said: string) => {
    const reason = said.trim()
    return reason === ''
      ? Effect.fail(new EntryActionRefused({ action: 'abandon', reason: 'reason-required' }))
      : Effect.succeed(reason)
  }
  /** each of these taken back, and whoever was looking at the round told of it once */
  const takeBack = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    records: readonly RecordStanding[],
    reason: string,
    as: Principal,
  ) {
    let cancelledReview = false
    const stayed: RecordStanding[] = []
    for (const one of records) {
      const withdrawn = yield* voidAdministrativeEntryTx({
        tenantId,
        entryId: one.entryId,
        status: one.status,
        currentReviewInstanceId: one.currentReviewInstanceId,
        actorUserId: as.userId,
        reason,
      })
      if (!withdrawn.voided) stayed.push(one)
      else cancelledReview = cancelledReview || withdrawn.cancelledReview
    }
    if (stayed.length < records.length)
      yield* announce(tenantId, batchId, [
        { kind: 'entries-changed' },
        { kind: 'result-changed' },
        ...(cancelledReview
          ? ([{ kind: 'review-inbox-changed' }, { kind: 'review-instance-changed' }] as const)
          : []),
      ])
    return stayed
  })

  const revoke = Effect.fn('Assessment.revokeRecords')(function* (
    tenantId: string,
    batchId: string,
    input: { readonly entryIds: readonly string[]; readonly reason: string },
    as: Principal,
  ) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* lockBatch(tenantId, batchId, as)
          if (!locked) return yield* new BatchNotFound()
          if (!(yield* deps.holdsRecord(tenantId, batchId, as.userId)))
            return yield* new AccessDenied({ reason: 'assessment.entry.record' })
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          const reason = yield* reasonOf(input.reason)
          const known = yield* recordsStanding(tenantId, [...new Set(input.entryIds)], {
            batchId,
            userId: as.userId,
          })
          // one refusal for a record that is not there and one that is not the reader's
          const refused = [...new Set(input.entryIds)].flatMap((entryId) =>
            known.some((one) => one.entryId === entryId && one.reached)
              ? []
              : [{ entryId, why: 'entry-not-found' }],
          )
          const gates = new Map<string, (participantId: string) => ActionDecision>()
          const able: RecordStanding[] = []
          for (const one of known) {
            if (!one.reached || one.status === 'voided') continue
            const admits =
              gates.get(one.itemId) ??
              (yield* deps
                .recordGate(as, batchId, one.itemId)
                .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die)))
            gates.set(one.itemId, admits)
            const why = whyNot(one, admits, as)
            if (why === null) able.push(one)
            else refused.push({ entryId: one.entryId, why })
          }
          const stayed = yield* takeBack(tenantId, batchId, able, reason, as)
          return {
            revoked: able.length - stayed.length,
            refused: [
              ...refused,
              ...stayed.map(({ entryId }) => ({ entryId, why: 'entry-changed' })),
            ],
          }
        }),
      ),
    )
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
          const reason = yield* reasonOf(input.reason)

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
            const why = whyNot(one, gate, as)
            if (why !== null) refused.push({ participantId: one.participantId, reason: why })
          }
          if (refused.length > 0)
            return yield* new AdministrativeRecordRefused({ blocked: refused })

          const [stayed] = yield* takeBack(tenantId, act.batchId, candidates, reason, as)
          if (stayed !== undefined)
            return yield* new AdministrativeRecordRefused({
              blocked: [{ participantId: stayed.participantId, reason: 'entry-not-abandonable' }],
            })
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
          return { affectedCount: candidates.length }
        }),
      ),
    )
  })

  return { revokeRecords: revoke, reverseAdministrativeRecord: reverse }
}
