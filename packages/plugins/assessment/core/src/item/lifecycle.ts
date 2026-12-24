import { Data, Effect, Result } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockBatch, oneBatch } from '../batch/db.ts'
import { bumpParticipantAttention } from '../entry/attention-db.ts'
import {
  insertEntryEvent,
  openEntriesOfItem,
  setEntryState,
  VOIDED_WITH_ITEM,
} from '../entry/db.ts'
import { cancelReviewInstance, insertReviewEvent, repointReviewRound } from '../entry/round-db.ts'
import {
  BatchReadOnly,
  ItemActionRefused,
  ItemConfigInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ItemScoringIncompatible,
  ScoringUnavailable,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { type FailureSite, probeIdentity } from '../scoring/failure-boundary.ts'
import { trialDerivedGrant } from '../scoring/impact-probe.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { deleteItemRows, itemOf, revisionOf, setItemLifecycle } from './db.ts'
import { itemAloneInPhaseScope, itemHasEntries, openRoundsOfItem } from './standing-db.ts'
import type { ItemDefinition } from './definition.ts'
import type { ItemDeps } from './deps.ts'
import { type ItemView, toView } from './views.ts'

// Bringing a question into force, withdrawing it, and throwing a draft away.

export type ItemLifecycleError = ItemNotFound | BatchReadOnly | AccessDenied | ItemActionRefused

/**
 * Putting a question on the round runs its configuration through the same
 * trial a saved one faces, so it refuses in the same words rather than in a
 * second vocabulary for the same problem.
 */
export type ItemStatusError =
  | ItemLifecycleError
  | ItemConfigInvalid
  | ItemScoringIncompatible
  | ScoringUnavailable
  | ItemRevisionConflict

export interface ItemLifecycle {
  readonly deleteItem: (
    tenantId: string,
    itemId: string,
    as: Principal,
  ) => Effect.Effect<void, ItemLifecycleError>
  readonly setItemStatus: (
    tenantId: string,
    itemId: string,
    input: { status: 'voided'; reason: string } | { status: 'active' },
    as: Principal,
  ) => Effect.Effect<ItemView, ItemStatusError, ScoringRuntimeCatalog>
}

export const makeItemLifecycle = (deps: ItemDeps, { issuesOf }: ItemDefinition): ItemLifecycle => {
  const { withDb } = deps

  const refuse = (action: string, reason: string) => new ItemActionRefused({ action, reason })

  /**
   * A granted question on its way to being scored, whose rule has not been
   * tried against the amount it grants.
   *
   * Raised inside the transaction, so nothing written on the way survives:
   * the rule is tried outside it and the write runs again carrying the
   * identity it was tried for.
   */
  class GrantTrialNeeded extends Data.TaggedError('GrantTrialNeeded')<{
    readonly site: FailureSite
    readonly revisionId: string
    readonly identity: string
  }> {}

  const deleteItem: ItemLifecycle['deleteItem'] = Effect.fn('Assessment.deleteItem')(
    function* (tenantId, itemId, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const located = yield* itemOf(tenantId, itemId)
            if (located === null) return yield* new ItemNotFound()
            yield* deps
              .requireBatchVisible(tenantId, located.batchId, as)
              .pipe(Effect.catchTag('ACCESS_DENIED', () => new ItemNotFound()))
            const locked = yield* lockBatch(tenantId, located.batchId, as)
            // a question cannot outlive the round it belongs to, so a round
            // that is gone answers the only question asked here
            if (locked === null) return yield* new ItemNotFound()
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            yield* deps.requireRosterReach(as, tenantId, located.batchId)
            // only the state read under the lock decides: a publish landing
            // between the locate read and the lock must be seen, or a question
            // that has since been asked would be deleted on the strength of
            // having been a draft a moment ago
            const item = yield* itemOf(tenantId, itemId)
            if (item === null) return yield* new ItemNotFound()
            // deletion is for questions nothing ever happened to: one never
            // published, or any question in a round that has not started -
            // and in neither case with a single entry against it. Anything
            // more is a void, which keeps the record.
            if (item.status !== 'draft' && locked.status !== 'draft') {
              return yield* refuse('delete', 'item-published')
            }
            if (yield* itemHasEntries(tenantId, itemId)) {
              return yield* refuse('delete', 'item-has-entries')
            }
            // a supplementary phase that opens only this question would be
            // left with an empty allowance, which opens every question in the
            // round instead. Widening a phase is the plan's decision to make,
            // never a side effect of removing a question
            if (yield* itemAloneInPhaseScope(tenantId, itemId)) {
              return yield* refuse('delete', 'item-last-in-phase-scope')
            }
            yield* deleteItemRows(tenantId, itemId)
            // The two things every other write here does and this one did
            // not. A question removed from a running round stayed on the
            // screens of everybody else looking at it, and the round's
            // configuration log kept a creation with nothing beside it -
            // which reads as a question that is still there.
            yield* deps.recordConfigChange(
              tenantId,
              item.batchId,
              locked.status,
              { deletedItem: itemId },
              as.userId,
              null,
            )
            yield* announce(tenantId, item.batchId, [{ kind: 'item-changed' }])
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  const setItemStatus: ItemLifecycle['setItemStatus'] = Effect.fn('Assessment.setItemStatus')(
    function* (tenantId, itemId, input, as) {
      const runtime = yield* ScoringRuntimeCatalog
      // what the granted question's rule was tried for, once it has been;
      // the write below reads it each time it runs
      let tried: string | null = null
      const write = withDb(
        transaction(
          Effect.gen(function* () {
            const located = yield* itemOf(tenantId, itemId)
            if (located === null) return yield* new ItemNotFound()
            yield* deps
              .requireBatchVisible(tenantId, located.batchId, as)
              .pipe(Effect.catchTag('ACCESS_DENIED', () => new ItemNotFound()))
            const locked = yield* lockBatch(tenantId, located.batchId, as)
            // a question cannot outlive the round it belongs to
            if (locked === null) return yield* new ItemNotFound()
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            yield* deps.requireRosterReach(as, tenantId, located.batchId)
            // where the question stands is read under the lock, never before
            // it: whether this call publishes or restores, what it may say no
            // to, and what it writes down afterwards all follow from that one
            // answer, and the locate read above can already be out of date
            const item = yield* itemOf(tenantId, itemId)
            if (item === null) return yield* new ItemNotFound()
            if (input.status === 'voided' && locked.status === 'draft') {
              // a draft round has no facts to keep; the ceremony would
              // record nothing - delete instead
              return yield* refuse('void', 'batch-draft')
            }

            if (input.status === 'voided') {
              const reason = input.reason.trim()
              if (reason === '') return yield* refuse('void', 'reason-required')
              const moved = yield* setItemLifecycle({
                tenantId,
                itemId,
                to: 'voided',
                actorId: as.userId,
                reason,
              })
              if (!moved) return yield* refuse('void', 'item-not-active')
              // open work dies with the question; decided work stands
              for (const entry of yield* openEntriesOfItem(tenantId, itemId)) {
                let told = false
                if (entry.status === 'in_review' && entry.currentReviewInstanceId !== null) {
                  const cancelled = yield* cancelReviewInstance({
                    tenantId,
                    instanceId: entry.currentReviewInstanceId,
                    outcome: 'cancelled',
                  })
                  if (cancelled) {
                    // the why travels with it, as it does on the claims no
                    // round was open for
                    yield* insertReviewEvent({
                      tenantId,
                      reviewInstanceId: entry.currentReviewInstanceId,
                      kind: 'cancelled-item-voided',
                      actorId: as.userId,
                      comment: reason,
                    })
                    told = true
                  }
                }
                const voided = yield* setEntryState({
                  tenantId,
                  entryId: entry.id,
                  from: ['draft', 'in_review', 'needs_revision'],
                  to: 'voided',
                })
                if (!voided) continue
                // A claim with no round to say it is told on its own trail,
                // so a draft that went with its question is never mistaken
                // for one its owner gave up; either way its owner hears.
                if (!told) {
                  yield* insertEntryEvent({
                    tenantId,
                    entryId: entry.id,
                    kind: VOIDED_WITH_ITEM,
                    actorId: as.userId,
                    reason,
                  })
                }
                yield* bumpParticipantAttention(tenantId, entry.id)
              }
              // An appeal is open work too, on a decided claim: the claim
              // keeps the standing it had while it is appealed (§32.21), so
              // it is not among the entries above, and its round is found
              // by the round. The round ends as the question's others did;
              // the claim, which stands, goes back to standing on the
              // decision the appeal was contesting - left on a cancelled
              // round, it could never be appealed again once the question
              // is restored.
              for (const round of yield* openRoundsOfItem(tenantId, itemId)) {
                const cancelled = yield* cancelReviewInstance({
                  tenantId,
                  instanceId: round.id,
                  outcome: 'cancelled',
                })
                if (!cancelled) continue
                yield* insertReviewEvent({
                  tenantId,
                  reviewInstanceId: round.id,
                  kind: 'cancelled-item-voided',
                  actorId: as.userId,
                  comment: reason,
                })
                yield* repointReviewRound({
                  tenantId,
                  entryId: round.entryId,
                  from: round.id,
                  to: round.appealedInstanceId,
                })
              }
              yield* deps.recordConfigChange(
                tenantId,
                item.batchId,
                locked.status,
                { voidedItem: itemId },
                as.userId,
                reason,
              )
            } else {
              // Publishing asks the question of the round for the first time;
              // restoring reopens one that was withdrawn. Both are the same
              // write, and neither reaches backwards: entries voided with a
              // question stay voided, cancelled rounds stay cancelled.
              const publishing = item.status === 'draft'
              // Both are also the moment the configuration becomes live, and
              // it has never been judged as a live one: a draft was composed
              // under no such trial, and the round's window is re-read only
              // against the questions it is already asking. So it faces the
              // save's own gauntlet here, and is refused in the save's own
              // words.
              const current =
                item.currentRevisionId === null
                  ? null
                  : yield* revisionOf(tenantId, item.currentRevisionId)
              if (current === null) {
                return yield* refuse(publishing ? 'publish' : 'restore', 'item-not-configured')
              }
              const batch = yield* oneBatch(tenantId, item.batchId)
              const issues = yield* issuesOf({
                tenantId,
                item,
                current,
                materialRange: deps.parseRange(String(batch!.materialRange)),
                config: {
                  entryChannels: current.entryChannels,
                  formConfig: current.formConfig,
                  scoringConfig: current.scoringConfig,
                  reviewPolicy: current.reviewPolicy,
                  displayConfig: current.displayConfig,
                },
              })
              if (issues.length > 0) return yield* new ItemConfigInvalid({ issues })
              // A granted question is scored at every read of every account
              // in the round, on the amount its rule pays, and a failure
              // there is taken for a state that cannot happen. So the rule
              // pays it once before the question counts - whether it was
              // never asked before or is being asked again.
              if (deps.catalogs.itemTypes.get(item.itemType)?.interaction === 'derived') {
                const plan = yield* readScoringPlan(current).pipe(Effect.orDie)
                const identity = probeIdentity({ revisionId: current.id, planHash: plan.planHash })
                if (tried !== identity) {
                  return yield* new GrantTrialNeeded({
                    site: { tenantId, batchId: item.batchId, itemId, plan },
                    revisionId: current.id,
                    identity,
                  })
                }
              }
              const moved = yield* setItemLifecycle({ tenantId, itemId, to: 'active' })
              if (!moved) {
                return yield* refuse(
                  publishing ? 'publish' : 'restore',
                  publishing ? 'item-not-draft' : 'item-not-voided',
                )
              }
              yield* deps.recordConfigChange(
                tenantId,
                item.batchId,
                locked.status,
                publishing ? { publishedItem: itemId } : { restoredItem: itemId },
                as.userId,
                null,
              )
            }
            yield* announce(tenantId, item.batchId, [
              { kind: 'item-changed' },
              { kind: 'entries-changed' },
              { kind: 'review-inbox-changed' },
              { kind: 'review-instance-changed' },
              { kind: 'result-changed' },
            ])
            const written = (yield* itemOf(tenantId, itemId))!
            const revision =
              written.currentRevisionId === null
                ? null
                : yield* revisionOf(tenantId, written.currentRevisionId)
            return toView(written, revision)
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )

      // As many passes as the trial needs and never more than two: the
      // first stops to ask, the rule is tried outside any transaction, the
      // second carries what it was tried for. A second pass that finds the
      // question's configuration moved meanwhile is told so, not tried again.
      const first = yield* Effect.result(write)
      if (Result.isSuccess(first)) return first.success
      if (!(first.failure instanceof GrantTrialNeeded)) return yield* first.failure
      const grant = yield* trialDerivedGrant(runtime, first.failure.site)
      if (grant.refused || grant.executionFailed) {
        yield* Effect.logWarning('a granted question cannot pay its own amount', {
          itemId,
          derived: grant,
        })
        return yield* new ItemScoringIncompatible({
          itemId,
          approved: { total: 0, refused: 0, executionFailed: 0 },
          derived: grant,
        })
      }
      tried = first.failure.identity
      const second = yield* Effect.result(write)
      if (Result.isSuccess(second)) return second.success
      if (second.failure instanceof GrantTrialNeeded) {
        return yield* new ItemRevisionConflict({
          itemId,
          currentRevisionId: second.failure.revisionId,
        })
      }
      return yield* second.failure
    },
  )

  return {
    deleteItem,

    setItemStatus,
  }
}
