import { Clock, Effect, Result } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { boundedCounter } from '@qualy/telemetry/metrics'
import { lockBatch, oneBatch } from '../batch/db.ts'
import {
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryNotFound,
  EntryPayloadInvalid,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { revisionOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { enterableFrom, resolvePolicy, stageArrival } from '../review/chain.ts'
import { withdrawStandingsOf } from '../review/db.ts'
import { policyModeOf, readPolicy } from '../review/policy.ts'
import { probeIdentity, ProbeNeeded, settleWithProbe } from '../scoring/failure-boundary.ts'
import { provenRecognition } from '../scoring/proven-recognition.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { currentRecognitionOf, insertRecognition } from '../scoring/recognition-db.ts'
import { recognitionHash, seedFromEvidence } from '../scoring/recognition.ts'
import { entryOf, entryRevisionOf, insertEntryEvent, setEntryState } from './db.ts'
import { type EntryDeps, refuse } from './deps.ts'
import { standingPlace } from './participant-db.ts'
import type { EntryPresenting } from './presenting.ts'
import type { EntryQuestion } from './question.ts'
import { timeGiven, underTime } from './revising.ts'
import {
  cancelReviewInstance,
  hasOpenRound,
  insertReviewEvent,
  insertReviewInstance,
  nextRoundNo,
} from './round-db.ts'
import type { EntryView } from './views.ts'

// Handing a claim in, taking it back, and walking away from it.

/** the activity stream's public vocabulary; raw event kinds never leave */
export type EntryStatusError =
  | EntryNotFound
  | ItemRevisionConflict
  | BatchReadOnly
  | EntryActionRefused
  | EntryPayloadInvalid
  | DeterminationRefused
  | ScoringUnavailable

/** filings handed on for review, and the refusals, with nothing else in the labels */
const entrySubmitCount = boundedCounter('qualy.assessment.entry.submit', {
  outcome: ['success', 'refused'],
})

export interface StatusMethods {
  readonly setEntryStatus: (
    tenantId: string,
    entryId: string,
    to: 'in_review' | 'draft' | 'voided',
    as: Principal,
    /** the question the caller's screen showed when the press happened */
    expectedItemRevisionId?: string,
    /** the version of the claim that screen showed, when handing it on */
    expectedEntryRevisionId?: string,
  ) => Effect.Effect<EntryView, EntryStatusError, ScoringRuntimeCatalog>
}

export const makeStatusMethods = (
  deps: EntryDeps,
  { view, revisionView, loadEntry }: EntryPresenting,
  { driverOf, sameQuestion }: EntryQuestion,
): StatusMethods => {
  const { withDb } = deps

  const setEntryStatus: StatusMethods['setEntryStatus'] = Effect.fn('Assessment.setEntryStatus')(
    function* (tenantId, entryId, to, as, expectedItemRevisionId, expectedEntryRevisionId) {
      const runtime = yield* ScoringRuntimeCatalog
      // a claim nobody reviews is approved by the rule at submission, so the
      // rule's arithmetic is asked first - between two runs of this
      // transaction, as every other determination is
      const attempt = (proven: string | null) =>
        withDb(
          transaction(
            Effect.gen(function* () {
              const located = yield* entryOf(tenantId, entryId)
              if (located === null) return yield* new EntryNotFound()
              const locked = yield* lockBatch(tenantId, located.batchId, as)
              if (locked!.status === 'archived') return yield* new BatchReadOnly()
              const { entry, item, participant } = (yield* loadEntry(tenantId, entryId))!
              const action =
                to === 'in_review' ? 'submit' : to === 'voided' ? 'abandon' : 'withdraw'
              // only handing it on is a decision about today's rules; taking
              // it back or giving it up must not be refused because the form
              // moved (§32.69)
              if (to === 'in_review') yield* sameQuestion(item, expectedItemRevisionId)
              if (participant.userId !== as.userId) return yield* refuse(action, 'not-your-entry')
              // what goes to the reviewers is the version the person pressing
              // saw, not one another tab saved over it in the meantime
              if (
                to === 'in_review' &&
                expectedEntryRevisionId !== undefined &&
                expectedEntryRevisionId !== entry.currentRevisionId
              ) {
                return yield* refuse(action, 'entry-changed')
              }
              // the projection hides it; this is where it is refused. A fact
              // the office recorded or an import carried in is not the
              // subject's to withdraw, whatever the phase allows in general -
              // nor to file. An administrative record can reach `rejected`
              // (an appeal that did not carry), and from there submitting
              // would walk the ordinary route and re-file the office's own
              // finding as the subject's claim.
              if (entry.source !== 'self' && entry.source !== 'proxy') {
                if (action === 'abandon') return yield* refuse(action, 'entry-not-abandonable')
                if (to === 'in_review') return yield* refuse(action, 'entry-not-submittable')
              }
              if (participant.status !== 'active') {
                return yield* refuse(action, 'participant-not-active')
              }
              // every act answers to the phase plan, abandoning included
              // (§32.69): the plan is what keeps settled results still
              const code =
                to === 'in_review'
                  ? 'assessment.entry.submit'
                  : to === 'voided'
                    ? 'assessment.entry.abandon'
                    : 'assessment.entry.withdraw'
              // - except on a claim sent back with time to put it right in,
              // which its owner may hand in or give up until that runs out
              // (§32.120 ②)
              const decision = underTime(
                yield* deps
                  .authorize(as, code, entry.batchId, {
                    itemId: item.id,
                    participantId: participant.id,
                  })
                  .pipe(
                    Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)),
                  ),
                timeGiven(entry, yield* Clock.currentTimeMillis),
              )
              if (!decision.allowed) return yield* refuse(action, decision.reason)

              if (to === 'in_review') {
                // draft, or rejected as it stands (§32.65): the round said no
                // to this filing, and re-asking with the same filing is the
                // participant's right. needs_revision is not - that round
                // asked for different material and only a new version answers
                if (entry.status !== 'draft' && entry.status !== 'rejected') {
                  return yield* refuse(action, 'entry-not-submittable')
                }
                // one open round per claim (§15): a refused claim whose appeal
                // is being heard is answered by that round, and a second one
                // beside it - or an approval by rule that leaves it behind -
                // is not a thing the claim can carry
                if (yield* hasOpenRound(tenantId, entryId)) {
                  return yield* refuse(action, 'appeal-under-way')
                }
                if (item.status !== 'active') return yield* refuse(action, 'item-not-active')
                if (entry.currentRevisionId === null) {
                  return yield* refuse(action, 'entry-not-submittable')
                }
                const current = yield* entryRevisionOf(tenantId, entry.currentRevisionId)
                // Two versions of the question, two different jobs (§32.62).
                // What was written is read as an answer to the form it was
                // written under; what happens to it now - which form it has to
                // satisfy, whose route it walks - is the question as it stands
                // today. Nothing has begun yet, so there is nothing to
                // grandfather: a draft that has been sitting since before the
                // form gained a required field is a draft that is not finished.
                const written = yield* revisionOf(tenantId, current!.itemRevisionId)
                const live =
                  item.currentRevisionId === null
                    ? null
                    : yield* revisionOf(tenantId, item.currentRevisionId)
                if (written === null || live === null) {
                  return yield* refuse(action, 'item-not-configured')
                }
                const batch = yield* oneBatch(tenantId, entry.batchId)
                const driver = driverOf(item)
                if (driver === undefined) return yield* refuse(action, 'item-type-not-installed')
                const carried =
                  driver.projectPayload === undefined
                    ? current!.payload
                    : driver.projectPayload(written.formConfig, live.formConfig, current!.payload)
                const readable = yield* Effect.result(
                  driver.decodePayload(live.formConfig, carried, {
                    materialRange: deps.parseRange(String(batch!.materialRange)),
                  }),
                )
                if (Result.isFailure(readable)) {
                  // not "you cannot submit": the form asks for something this
                  // draft does not have yet, and the way on is to go and fill
                  // it in
                  return yield* refuse(action, 'entry-needs-revision')
                }

                // A question that answers to nobody (§32.65, mode:'none'):
                // the submission is the decision. Approved on the spot, said
                // in the entry's own record, and no round ever exists - so
                // there is nothing to withdraw and nothing to appeal.
                if (policyModeOf(live.reviewPolicy) === 'none') {
                  // determined by the rule itself, against the configuration
                  // in force now - the same one that decided there is nobody
                  // to ask. A previous determination, if this claim was
                  // approved before, is superseded rather than edited.
                  const standing = yield* currentRecognitionOf(tenantId, entryId)
                  const livePlan = yield* Effect.orDie(readScoringPlan(live))
                  // nobody is going to be asked, so the defaults are the whole
                  // determination - and if they do not add up to a complete
                  // one, this claim cannot become approved at all. The compiler
                  // refuses that configuration, so reaching it means the
                  // question changed under an old plan.
                  const determined = yield* provenRecognition(
                    livePlan,
                    seedFromEvidence(livePlan, carried),
                    deps.parseRange(String(batch!.materialRange)),
                  ).pipe(
                    // a date outside the round is the claim's own to fix,
                    // and said on the field it was filed in - the one thing
                    // the participant can change. Anything else means nobody
                    // is misfiling anything: the question was configured so
                    // that a claim nobody reviews cannot be fully
                    // determined, which is a refusal about this round
                    Effect.catchTag('ASSESSMENT_ENTRY_PAYLOAD_INVALID', (invalid) => {
                      const outside = invalid.issues.filter(
                        (issue) => issue.reason === 'out-of-material-range',
                      )
                      if (outside.length === 0) {
                        return Effect.fail<EntryActionRefused | EntryPayloadInvalid>(
                          refuse(action, 'item-not-configured'),
                        )
                      }
                      return Effect.fail(
                        new EntryPayloadInvalid({
                          issues: outside.map((issue) => {
                            const recognitionId = issue.field.slice('recognition.'.length)
                            const binding = Object.hasOwn(livePlan.defaultBindings, recognitionId)
                              ? livePlan.defaultBindings[recognitionId]
                              : undefined
                            return {
                              field: binding === undefined ? issue.field : binding.payloadKey,
                              reason: 'out-of-material-range',
                            }
                          }),
                        }),
                      )
                    }),
                  )
                  const identity = probeIdentity({
                    revisionId: live.id,
                    planHash: livePlan.planHash,
                    entryRevisionId: current!.id,
                    standing: standing?.id ?? null,
                    recognition: recognitionHash(determined),
                  })
                  if (proven !== identity) {
                    return yield* new ProbeNeeded({
                      probe: {
                        identity,
                        revisionId: live.id,
                        tenantId,
                        batchId: entry.batchId,
                        itemId: entry.itemId,
                        plan: livePlan,
                        recognition: determined,
                      },
                    })
                  }
                  const recognitionId = yield* insertRecognition({
                    tenantId,
                    batchId: entry.batchId,
                    entryId,
                    entryRevisionId: current!.id,
                    itemId: entry.itemId,
                    itemRevisionId: live.id,
                    values: determined,
                    source: 'system',
                    createdBy: as.userId,
                    ...(standing === null ? {} : { supersedesId: standing.id }),
                  })
                  const settled = yield* setEntryState({
                    tenantId,
                    entryId,
                    from: ['draft', 'rejected'],
                    to: 'approved',
                    handedIn: true,
                    currentRecognitionId: recognitionId,
                    // A claim that was refused, and is now approved by a rule
                    // instead, no longer stands on that refusal. Leaving the
                    // old round attached would keep offering an appeal against
                    // a decision this approval has already replaced.
                    currentReviewInstanceId: null,
                  })
                  if (!settled) return yield* refuse(action, 'entry-not-submittable')
                  yield* insertEntryEvent({
                    tenantId,
                    entryId,
                    kind: 'auto-approved',
                    actorId: as.userId,
                  })
                  yield* announce(tenantId, entry.batchId, [
                    { kind: 'entries-changed', subjectUserId: participant.userId },
                    { kind: 'result-changed', subjectUserId: participant.userId },
                  ])
                  const written = (yield* entryOf(tenantId, entryId))!
                  const { participant: after } = (yield* loadEntry(tenantId, entryId))!
                  return view(
                    written,
                    yield* revisionView(tenantId, written.currentRevisionId),
                    as,
                    after,
                  )
                }

                // Both routes, resolved once against this person's frozen
                // lineage and snapshotted. The escalation route is resolved here
                // too, though most rounds never reach it: escalating must
                // not re-resolve an organization that has moved since (§14).
                const policy = yield* resolvePolicy({
                  tenantId,
                  batchId: entry.batchId,
                  policy: readPolicy(live.reviewPolicy),
                  lineage: participant.anchorLineage,
                })
                const first = enterableFrom(policy, 'normal', 0)
                // every stage named a level this person sits under none of:
                // there is nowhere to anchor a round, and no later grant can
                // supply it - the configuration itself is wrong here
                if (first === null) return yield* refuse(action, 'review-level-missing')
                const place = yield* standingPlace(tenantId, first)
                if (place === null) return yield* refuse(action, 'review-level-missing')
                // Nobody can act at the stage today - which is the round's
                // problem, not this person's. The round is written down as
                // blocked with its reason so the patrol and the alert panel
                // own it, and it heals the moment somebody is appointed (§14).
                // A vacant step with no unit at all is the same case, and
                // stands blocked where it is rather than refusing the filing.
                const arrived = yield* stageArrival({
                  tenantId,
                  batchId: entry.batchId,
                  stage: first,
                  subjectUserId: participant.userId,
                  actorId: current!.actorId,
                })

                const roundNo = yield* nextRoundNo(tenantId, entryId)
                const instanceId = yield* insertReviewInstance({
                  tenantId,
                  entryId,
                  revisionId: entry.currentRevisionId,
                  roundNo,
                  policyRevisionId: live.id,
                  // the same revision today, said twice on purpose: procedure and
                  // recognition contract are separate facts about this round
                  recognitionRevisionId: live.id,
                  effectivePolicy: policy,
                  // an ordinary submission: it walks the ordinary route, and
                  // whoever it reaches may end it (§32.63)
                  route: 'normal',
                  stageId: first.id,
                  roleIds: first.roleIds,
                  nodeId: place.nodeId,
                  nodePath: place.nodePath,
                  state: arrived.state,
                  blockedReason: arrived.blockedReason,
                })
                yield* insertReviewEvent({
                  tenantId,
                  reviewInstanceId: instanceId,
                  kind: 'submitted',
                  actorId: as.userId,
                  route: 'normal',
                  stageId: first.id,
                })
                if (arrived.state === 'blocked') {
                  yield* insertReviewEvent({
                    tenantId,
                    reviewInstanceId: instanceId,
                    kind: 'assignee-not-found',
                    actorId: null,
                    route: 'normal',
                    stageId: first.id,
                  })
                }
                const moved = yield* setEntryState({
                  tenantId,
                  entryId,
                  from: ['draft', 'rejected'],
                  to: 'in_review',
                  handedIn: true,
                  currentReviewInstanceId: instanceId,
                })
                // unreachable while the batch lock is held over a fresh read;
                // checked so a future reordering fails loudly instead of
                // leaving a review round attached to nothing
                if (!moved) return yield* refuse(action, 'entry-not-submittable')
                yield* deps.arrived({
                  tenantId,
                  batchId: entry.batchId,
                  entryId,
                  subjectUserId: participant.userId,
                  instanceId,
                  because: 'filed',
                })
              } else if (to === 'voided') {
                // Walking away from a claim (§32.65, widened by §32.69): the
                // history stays - the rounds, the words, the versions - and
                // the quota place opens. A live round is closed as cancelled
                // first; an approved conclusion is left exactly as written -
                // the review was not undone, the claim just stopped being
                // used - and the scorer stops counting it because the entry
                // is no longer an effective fact.
                if (entry.status === 'voided') {
                  return yield* refuse(action, 'entry-not-abandonable')
                }
                // The round, not the status: a claim under appeal keeps the
                // standing it already had (§32.21), so an approved or refused
                // claim can be carrying an open round. Left open, it would go
                // on sitting in reviewers' queues and holding the batch open
                // over a claim nobody is making any more. The pointer outlives
                // its round, so `false` is "nothing was open" - which only an
                // `in_review` claim cannot be.
                const closed =
                  entry.currentReviewInstanceId !== null &&
                  (yield* cancelReviewInstance({
                    tenantId,
                    instanceId: entry.currentReviewInstanceId,
                    outcome: 'cancelled',
                  }))
                if (entry.status === 'in_review' && !closed) {
                  return yield* refuse(action, 'entry-not-abandonable')
                }
                if (closed) {
                  yield* insertReviewEvent({
                    tenantId,
                    reviewInstanceId: entry.currentReviewInstanceId!,
                    kind: 'cancelled-by-submitter',
                    actorId: as.userId,
                  })
                }
                const moved = yield* setEntryState({
                  tenantId,
                  entryId,
                  from: ['draft', 'rejected', 'needs_revision', 'in_review', 'approved'],
                  to: 'voided',
                  ...(entry.currentReviewInstanceId === null
                    ? {}
                    : { currentReviewInstanceId: null }),
                })
                if (!moved) return yield* refuse(action, 'entry-not-abandonable')
                yield* insertEntryEvent({
                  tenantId,
                  entryId,
                  kind: 'abandoned-by-submitter',
                  actorId: as.userId,
                })
              } else {
                // The round, not the status: a claim under appeal keeps the
                // standing it already had (§32.21). The entry goes on
                // pointing at its round after that round ends, so open is
                // what the round row says rather than what the pointer says.
                if (
                  entry.currentReviewInstanceId === null ||
                  !(yield* hasOpenRound(tenantId, entryId))
                ) {
                  return yield* refuse(action, 'entry-not-withdrawable')
                }
                // withdrawing ends where review begins (§32.69), and an
                // appeal round is never withdrawable back to draft - the
                // decision under appeal would be quietly unmade with it
                const standing = (yield* withdrawStandingsOf(tenantId, [
                  entry.currentReviewInstanceId,
                ])).get(entry.currentReviewInstanceId)
                if (standing?.origin === 'appeal') {
                  return yield* refuse(action, 'appeal-not-withdrawable')
                }
                if (standing?.begun === true) {
                  return yield* refuse(action, 'review-under-way')
                }
                const cancelled = yield* cancelReviewInstance({
                  tenantId,
                  instanceId: entry.currentReviewInstanceId,
                  outcome: 'cancelled',
                })
                if (!cancelled) return yield* refuse(action, 'entry-not-withdrawable')
                yield* insertReviewEvent({
                  tenantId,
                  reviewInstanceId: entry.currentReviewInstanceId,
                  kind: 'cancelled-by-submitter',
                  actorId: as.userId,
                })
                const moved = yield* setEntryState({
                  tenantId,
                  entryId,
                  from: ['in_review'],
                  to: 'draft',
                  currentReviewInstanceId: null,
                })
                if (!moved) return yield* refuse(action, 'entry-not-withdrawable')
                // the user act in the entry's own ledger: the round's
                // cancelled-by-submitter above is closing bookkeeping, and
                // the activity feed must not have to guess which business
                // act - withdraw or abandon - stood behind it (§32.73)
                yield* insertEntryEvent({
                  tenantId,
                  entryId,
                  kind: 'withdrawn-by-submitter',
                  actorId: as.userId,
                })
              }
              // coarse across the three branches: whichever way the claim
              // moved, its owner's paper, the reviewers' queues and any open
              // round may all read differently now
              yield* announce(tenantId, entry.batchId, [
                { kind: 'entries-changed', subjectUserId: participant.userId },
                { kind: 'review-inbox-changed' },
                { kind: 'review-instance-changed' },
                { kind: 'result-changed', subjectUserId: participant.userId },
              ])
              const written = (yield* entryOf(tenantId, entryId))!
              return view(
                written,
                yield* revisionView(tenantId, written.currentRevisionId),
                as,
                participant,
              )
            }),
          ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
        )
      const acted = settleWithProbe(runtime, attempt, (first, again) =>
        // the question moved under the claim, or the claim itself moved:
        // each is said in the words the caller already knows
        again.revisionId !== first.revisionId
          ? new ItemRevisionConflict({ itemId: first.itemId, currentRevisionId: again.revisionId })
          : refuse('submit', 'entry-not-submittable'),
      )
      // only the handing-on is a counted business signal; a typed failure is
      // a refusal, a defect is an outage and stays out of the business count
      return yield* to === 'in_review'
        ? acted.pipe(
            Effect.tap(() => entrySubmitCount({ outcome: 'success' })),
            Effect.tapError(() => entrySubmitCount({ outcome: 'refused' })),
          )
        : acted
    },
  )

  return {
    setEntryStatus,
  }
}
