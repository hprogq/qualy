import { Effect } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockBatch } from '../batch/db.ts'
import { BatchReadOnly, EntryActionRefused, EntryNotFound, EntryPayloadInvalid } from '../errors.ts'
import { announce } from '../live/events.ts'
import { deadlineFor } from '../review/deadline.ts'
import type { ResponseWithin } from '../review/terms.ts'
import { voidAdministrativeEntryTx } from './administrative-write.ts'
import { bumpParticipantAttention } from './attention-db.ts'
import { entryOf, insertEntryEvent, setEntryState } from './db.ts'
import { type EntryDeps, refuse } from './deps.ts'
import { staffReachesParticipant } from './participant-db.ts'
import type { EntryPresenting } from './presenting.ts'
import { cancelReviewInstance, insertReviewEvent } from './round-db.ts'
import type { EntryView } from './views.ts'

// Staff stepping in on a claim that is not theirs.

/**
 * What an administrator may do to a claim without pretending to be its
 * reviewer.
 *
 * Sending one back is not a rejection and not a decision: it is the round's
 * own arrangements changing under a claim, and the person who may change
 * those arrangements saying so. Judging stays with whoever actually holds
 * the level - `decideReview` still refuses anybody else, administrator or
 * not (§32.62).
 */
export interface InterveneInput {
  /**
   * `return-for-revision` hands a claim back to the person who filed it.
   *
   * `void` withdraws a fact nobody filed. A record or an import is not its
   * subject's to give up - letting them would let a student delete a
   * penalty - so the way one stops counting is a member of staff saying so,
   * with a reason, which is what this is. Correcting one is voiding it and
   * recording again.
   */
  readonly kind: 'return-for-revision' | 'void'
  readonly reason: string
  /**
   * How long its owner has to put a claim sent back right (§32.120); absent
   * where the round sets no deadlines, and for a withdrawal, which gives
   * nothing back.
   */
  readonly within?: ResponseWithin | null
}

export type InterveneError =
  | EntryNotFound
  | BatchReadOnly
  | EntryActionRefused
  | EntryPayloadInvalid
  | AccessDenied

export interface InterventionMethods {
  readonly interveneOnEntry: (
    tenantId: string,
    entryId: string,
    input: InterveneInput,
    as: Principal,
  ) => Effect.Effect<EntryView, InterveneError>
}

export const makeInterventionMethods = (
  deps: EntryDeps,
  { view, shownRevisionOf, revisionView, loadEntry, ownerMayRefile }: EntryPresenting,
): InterventionMethods => {
  const { withDb } = deps

  /**
   * The round's arrangements changed under a claim, and somebody who may
   * change them says so.
   *
   * Deliberately not `decideReview`: that one asks whether the caller really
   * holds the level the round is standing at, and it should keep asking. An
   * administrator whose level has nobody in it does not become that level's
   * reviewer by having the power to fix the question - they end the round and
   * hand the claim back, in those words.
   *
   * The review phase gate is not consulted either. This is how a claim
   * stranded on an empty level gets out, and a gate that has since closed is
   * exactly the situation it has to work in.
   */
  const interveneOnEntry: InterventionMethods['interveneOnEntry'] = Effect.fn(
    'Assessment.interveneOnEntry',
  )(function* (tenantId, entryId, input, as) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const located = yield* entryOf(tenantId, entryId)
          if (located === null) return yield* new EntryNotFound()
          const locked = yield* lockBatch(tenantId, located.batchId, as)
          if (locked!.status === 'archived') return yield* new BatchReadOnly()
          const reason = input.reason.trim()
          if (reason === '') {
            return yield* refuse(input.kind === 'void' ? 'abandon' : 'return', 'reason-required')
          }
          const loaded = yield* loadEntry(tenantId, entryId)
          if (loaded === null) return yield* new EntryNotFound()
          const { entry, participant } = loaded
          const administrative = entry.source === 'record' || entry.source === 'import'

          // Two interventions, two authorities - asked on the locked
          // connection, like every other write here. Sending a claim back is
          // running the round, which is the batch administrator's power.
          // Withdrawing a recorded fact is unmaking a record, and the design
          // gives that to whoever could have made it: the record authority,
          // over this participant's frozen anchor. A batch administrator
          // without it must not be able to unmake a deduction they could
          // never have entered, and the registrar who could must not need
          // the batch to be theirs.
          if (input.kind === 'void') {
            const decision = yield* deps
              .authorize(as, 'assessment.entry.record', located.batchId, {
                itemId: entry.itemId,
                participantId: participant.id,
              })
              .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)))
            if (!decision.allowed) return yield* refuse('abandon', decision.reason)
            // the same two-people rule as making the record: unmaking one
            // is the same power, so the subject of a deduction who happens
            // to hold it must not be able to erase the deduction. Their way
            // to disagree is the appeal, which somebody else decides.
            if (participant.userId === as.userId) {
              return yield* refuse('abandon', 'self-record-refused')
            }
            const reaches = yield* staffReachesParticipant({
              tenantId,
              batchId: located.batchId,
              userId: as.userId,
              permissionCode: 'assessment.entry.record',
              participant,
            })
            if (!reaches) return yield* refuse('abandon', 'participant-out-of-reach')
          } else {
            yield* deps.requireRosterReach(as, tenantId, located.batchId)
          }

          // Withdrawing a fact nobody filed.
          //
          // Its subject cannot abandon it - a student deleting a penalty is
          // the thing that rule exists to stop - so somebody has to be able
          // to, and it is whoever could have recorded it.
          if (input.kind === 'void') {
            if (!administrative) {
              // a claim its owner filed is theirs to give up; an
              // administrator taking it away is a different power and not
              // one anybody has asked for
              return yield* refuse('abandon', 'entry-not-abandonable')
            }
            const withdrawn = yield* voidAdministrativeEntryTx({
              tenantId,
              entryId,
              status: entry.status,
              currentReviewInstanceId: entry.currentReviewInstanceId,
              actorUserId: as.userId,
              reason,
            })
            if (!withdrawn.voided) return yield* refuse('abandon', 'entry-not-abandonable')
            yield* announce(tenantId, entry.batchId, [
              { kind: 'entries-changed', subjectUserId: participant.userId },
              { kind: 'result-changed', subjectUserId: participant.userId },
              // the queues too: a round just left them
              { kind: 'review-inbox-changed' },
              { kind: 'review-instance-changed' },
            ])
            const gone_ = (yield* entryOf(tenantId, entryId))!
            return view(
              gone_,
              yield* revisionView(tenantId, shownRevisionOf(gone_, participant, as)),
              as,
              participant,
            )
          }

          if (entry.status !== 'in_review' && entry.status !== 'approved') {
            return yield* refuse('return', 'entry-not-returnable')
          }
          // a recorded fact is not its subject's to rewrite, so handing it
          // back would leave it somewhere nobody can act: those are corrected
          // by voiding and recording again
          if (administrative) {
            return yield* refuse('return', 'entry-not-returnable')
          }
          const reviseBy = yield* deadlineFor({
            tenantId,
            batchId: entry.batchId,
            action: 'return',
            within: input.within ?? null,
          })
          // An approved claim handed back stops counting at once, and only
          // its owner can make it count again - by revising and sending it.
          // So it goes back only while its owner could do both
          // (`ownerMayRefile`); time given answers for the phase, since they
          // may do both until it runs out whatever stage the round is in.
          // Otherwise it would sit handed back with nobody able to act, and
          // the way to correct it is reopening or redetermining. A claim
          // still under review keeps the rescue it has always had, whatever
          // the phase.
          if (entry.status === 'approved') {
            const refile = yield* ownerMayRefile(
              tenantId,
              entry.batchId,
              loaded.item,
              participant,
              {
                timed: reviseBy !== null,
              },
            )
            if (!refile) return yield* refuse('return', 'owner-cannot-refile')
          }
          if (entry.currentReviewInstanceId !== null) {
            const ended = yield* cancelReviewInstance({
              tenantId,
              instanceId: entry.currentReviewInstanceId,
              outcome: 'superseded',
            })
            if (ended) {
              yield* insertReviewEvent({
                tenantId,
                reviewInstanceId: entry.currentReviewInstanceId,
                kind: 'returned-for-revision',
                actorId: as.userId,
                comment: reason,
              })
            }
          }
          const moved = yield* setEntryState({
            tenantId,
            entryId,
            from: ['in_review', 'approved'],
            to: 'needs_revision',
            currentReviewInstanceId: null,
            reviseBy,
          })
          if (!moved) return yield* refuse('return', 'entry-not-returnable')
          // an approved claim sent back has no open round to record this in,
          // and it is not a rejection: it gets its own line in the entry's
          // own log
          yield* insertEntryEvent({
            tenantId,
            entryId,
            kind: 'revision-required',
            actorId: as.userId,
            reason,
          })
          yield* bumpParticipantAttention(tenantId, entryId)
          // the paper too: a claim sent back from `approved` stops counting
          // the moment it moves, and the points it was carrying are gone
          yield* announce(tenantId, entry.batchId, [
            { kind: 'entries-changed', subjectUserId: participant.userId },
            { kind: 'review-inbox-changed' },
            { kind: 'review-instance-changed' },
            { kind: 'result-changed', subjectUserId: participant.userId },
          ])
          const written = (yield* entryOf(tenantId, entryId))!
          return view(
            written,
            yield* revisionView(tenantId, shownRevisionOf(written, participant, as)),
            as,
            participant,
          )
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  return {
    interveneOnEntry,
  }
}
