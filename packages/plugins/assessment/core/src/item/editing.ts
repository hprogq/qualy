import { Clock, Data, Effect, Result } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockBatch, oneBatch } from '../batch/db.ts'
import {
  BatchNotFound,
  BatchReadOnly,
  ItemChangeDecisionRequired,
  ItemConfigInvalid,
  ItemNotFound,
  ItemScoringIncompatible,
  ScoringUnavailable,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import { ScoringAuthoringPolicyCatalog, ScoringRuntimeCatalog } from '../plugin.ts'
import { responseRuleNow } from '../review/deadline.ts'
import { deadlineOf } from '../review/terms.ts'
import { normalizeScoringAuthoring } from '../scoring/authoring.ts'
import {
  type ScoringTrial,
  type StandingDetermination,
  trialRefuses,
  trialScoringImpact,
} from '../scoring/impact-probe.ts'
import { recognitionEvaluationHash } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { type ItemConfigInput, ITEMS_PER_BATCH_MOST, weightIssues } from './config.ts'
import { groupsOf } from './group-db.ts'
import {
  insertItem,
  itemCountOf,
  itemOf,
  mintRecognitionIds,
  nextPlaceIn,
  revisionOf,
  updateItemFields,
} from './db.ts'
import { itemHasEntries } from './standing-db.ts'
import type { ItemDefinition } from './definition.ts'
import type { ItemDeps } from './deps.ts'
import { handlingNote } from './handled.ts'
import {
  candidateImpactHashOf,
  type ChangeEffects,
  type ChangeImpact,
  decisionNeeded,
  missingDecisions,
  sendsBack,
  unchangedScoring,
} from './impact.ts'
import {
  type QuestionAt,
  type QuestionPartRefused,
  QuestionParts,
  QuestionPartWriters,
} from './parts.ts'
import { propagate } from './propagation.ts'
import { sameJson } from './same-json.ts'
import type { StrandingReading } from './stranding.ts'
import type { TrialReceipt } from './trial.ts'
import { type ItemView, toView } from './views.ts'

// Asking a question, and changing it.

export interface CreateItemInput {
  readonly itemType: string
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries: number | null
  /** where it stands in its group; after the ones there are when it does not say */
  readonly sortOrder?: number
  /** the question it is made from: what other plugins keep of that one it has as well */
  readonly like?: string
  readonly config: ItemConfigInput
}

export interface UpdateItemInput {
  readonly title?: string
  /**
   * What kind of question this is, for a question nothing has happened to
   * yet: a draft with no filings may still become a derived question or
   * stop being one. Refused once anything stands under it.
   */
  readonly itemType?: string
  readonly scoreGroupId?: string
  readonly maxEntries?: number | null
  /** where it stands in its group; after the others when it moves and does not say */
  readonly sortOrder?: number
  readonly config?: ItemConfigInput
  readonly reason?: string
  /** which version this edit was composed against; a stale one is refused */
  readonly expectedRevisionId?: string | null
  /** what should happen to work already under way (§32.62) */
  readonly effects?: ChangeEffects
}

export type CreateItemError = BatchNotFound | BatchReadOnly | AccessDenied | ItemConfigInvalid

export type UpdateItemError =
  | ItemNotFound
  | BatchNotFound
  | BatchReadOnly
  | AccessDenied
  | ItemChangeDecisionRequired
  | ItemConfigInvalid
  | ItemScoringIncompatible
  | ScoringUnavailable

/** what saving a question asks of the plugins beside this one */
export type QuestionWriting =
  | ScoringRuntimeCatalog
  | ScoringAuthoringPolicyCatalog
  | QuestionParts
  | QuestionPartWriters

export interface ItemEditing {
  readonly createItem: (
    tenantId: string,
    batchId: string,
    input: CreateItemInput,
    as: Principal,
  ) => Effect.Effect<ItemView, CreateItemError, QuestionWriting>
  readonly updateItem: (
    tenantId: string,
    itemId: string,
    input: UpdateItemInput,
    as: Principal,
  ) => Effect.Effect<ItemView, UpdateItemError, QuestionWriting>
}

export const makeItemEditing = (
  deps: ItemDeps,
  { compiledCandidate, appendRevision }: ItemDefinition,
  { strandingIssues, impactUnder }: StrandingReading,
): ItemEditing => {
  const { withDb, catalogs } = deps

  /**
   * The trial a scoring change owes, and the facts it needs.
   *
   * Raised inside the first pass of a save that has to run the candidate
   * arithmetic over what already stands determined: the pass rolls back
   * having written nothing, the trial runs outside any transaction, and
   * the save goes on from what it found. `token` names the state the
   * trial was drawn for, so the second pass can tell whether it still
   * applies.
   */
  class TrialNeeded extends Data.TaggedError('TrialNeeded')<{
    readonly trial: ScoringTrial
    /** the report as counted before the trial, whose token names the state */
    readonly impact: ChangeImpact
    readonly reasonRequired: boolean
  }> {}

  /** puts in place what was sent of what others keep, and answers all they keep of the question now */
  const partsOf = (
    at: QuestionAt,
    as: Principal,
    sent: Readonly<Record<string, unknown>> | undefined,
  ) =>
    Effect.gen(function* () {
      if (sent !== undefined) {
        yield* (yield* QuestionPartWriters)
          .put(at, as, sent)
          .pipe(
            Effect.catchTag(
              'QuestionPartRefused',
              ({ issues }: QuestionPartRefused) => new ItemConfigInvalid({ issues }),
            ),
          )
      }
      return yield* (yield* QuestionParts).held(at)
    })

  const createItem: ItemEditing['createItem'] = Effect.fn('Assessment.createItem')(
    function* (tenantId, batchId, input, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* deps.requireRosterReach(as, tenantId, batchId)
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            // counted under the batch lock, so two creations cannot both
            // take the last place
            if ((yield* itemCountOf(tenantId, batchId)) >= ITEMS_PER_BATCH_MOST) {
              return yield* new ItemConfigInvalid({
                issues: [{ path: 'batch', reason: 'too-many-items' }],
              })
            }
            const heavy = weightIssues(input.config)
            if (heavy.length > 0) return yield* new ItemConfigInvalid({ issues: heavy })
            const batch = yield* oneBatch(tenantId, batchId)
            const groups = yield* groupsOf(tenantId, batchId)
            if (!groups.some((group) => group.id === input.scoreGroupId)) {
              return yield* new ItemConfigInvalid({
                issues: [{ path: 'scoreGroupId', reason: 'group-not-in-batch' }],
              })
            }
            const like = input.like === undefined ? null : yield* itemOf(tenantId, input.like)
            if (input.like !== undefined && like?.batchId !== batchId) {
              return yield* new ItemConfigInvalid({
                issues: [{ path: 'like', reason: 'item-not-in-batch' }],
              })
            }
            const itemId = yield* insertItem({
              tenantId,
              batchId,
              itemType: input.itemType,
              title: input.title,
              scoreGroupId: input.scoreGroupId,
              maxEntries: input.maxEntries,
              sortOrder:
                input.sortOrder ?? (yield* nextPlaceIn(tenantId, batchId, input.scoreGroupId)),
            })
            const item = (yield* itemOf(tenantId, itemId))!
            const materialRange = deps.parseRange(String(batch!.materialRange))
            // the first revision stores the normalized form too: identities
            // are minted at creation, not at some later edit
            const normalized = yield* normalizeScoringAuthoring({
              current: null,
              submitted: input.config.scoringConfig,
              mint: mintRecognitionIds,
            })
            if ('issues' in normalized) {
              return yield* new ItemConfigInvalid({ issues: normalized.issues })
            }
            const config = { ...input.config, scoringConfig: normalized.config }
            const appended = yield* appendRevision({
              tenantId,
              item,
              current: null,
              materialRange,
              config,
              compiled: yield* compiledCandidate({
                tenantId,
                item,
                materialRange,
                config,
                previous: null,
                as,
              }),
              parts: yield* partsOf(
                { tenantId, batchId, itemId },
                as,
                config.parts ??
                  (like === null
                    ? undefined
                    : yield* (yield* QuestionParts).again({ tenantId, batchId, itemId: like.id })),
              ),
              actorId: as.userId,
              reason: null,
            })
            yield* deps.recordConfigChange(
              tenantId,
              batchId,
              locked.status,
              {
                itemCreated: {
                  itemId: item.id,
                  title: item.title,
                  revisionId: appended.revisionId,
                },
              },
              as.userId,
              null,
            )
            yield* announce(tenantId, item.batchId, [{ kind: 'item-changed' }])
            const written = (yield* itemOf(tenantId, itemId))!
            const revision =
              written.currentRevisionId === null
                ? null
                : yield* revisionOf(tenantId, written.currentRevisionId)
            return toView(written, revision)
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  const updateItem: ItemEditing['updateItem'] = Effect.fn('Assessment.updateItem')(
    function* (tenantId, itemId, input, as) {
      const runtime = yield* ScoringRuntimeCatalog

      /**
       * One pass through the save.
       *
       * With no receipt it either completes - a save that changes no
       * arithmetic, or one whose arithmetic nobody stands under - or stops
       * where it would have to run the candidate over what stands, and
       * says what to try. With a receipt for THIS state it completes,
       * judging by what the trial found; with one for another state it
       * hands back the report drawn afresh, because the answer it carries
       * was given to a question that has since changed.
       */
      const pass = (receipt: TrialReceipt | null) =>
        withDb(
          transaction(
            Effect.gen(function* () {
              const located = yield* itemOf(tenantId, itemId)
              if (located === null) return yield* new ItemNotFound()
              const locked = yield* lockBatch(tenantId, located.batchId, as)
              if (!locked) return yield* new BatchNotFound()
              yield* deps.requireRosterReach(as, tenantId, located.batchId)
              if (locked.status === 'archived') return yield* new BatchReadOnly()
              // only the state read under the lock is trusted: a void landing
              // between the locate read and the lock must be seen, or an edit
              // would quietly reconfigure a question that no longer runs
              const item = yield* itemOf(tenantId, itemId)
              if (item === null) return yield* new ItemNotFound()
              // a voided question keeps its history; un-voiding it is its own
              // act, not a side effect of an edit
              if (item.status === 'voided') {
                return yield* new ItemConfigInvalid({
                  issues: [{ path: 'item', reason: 'item-voided' }],
                })
              }
              if (input.scoreGroupId !== undefined) {
                const groups = yield* groupsOf(tenantId, item.batchId)
                if (!groups.some((group) => group.id === input.scoreGroupId)) {
                  return yield* new ItemConfigInvalid({
                    issues: [{ path: 'scoreGroupId', reason: 'group-not-in-batch' }],
                  })
                }
              }
              // What kind of question it is may still move while nothing has
              // happened to it: a draft nobody has filed into. Anything more
              // is a void and a replacement, because every filing, round and
              // determination stands under the kind it was made for.
              let target = item
              if (input.itemType !== undefined && input.itemType !== item.itemType) {
                if (!catalogs.itemTypes.has(input.itemType)) {
                  return yield* new ItemConfigInvalid({
                    issues: [{ path: 'itemType', reason: 'item-type-not-installed' }],
                  })
                }
                if (item.status !== 'draft' || (yield* itemHasEntries(tenantId, itemId))) {
                  return yield* new ItemConfigInvalid({
                    issues: [{ path: 'itemType', reason: 'item-type-frozen' }],
                  })
                }
                target = { ...item, itemType: input.itemType }
              }
              const current =
                item.currentRevisionId === null
                  ? null
                  : yield* revisionOf(tenantId, item.currentRevisionId)
              // Which version this edit was composed against. Without it two
              // administrators with the same question open both save, and the
              // second is answering an impact report drawn from a state that
              // stopped existing while they were reading it. Checked before
              // anything reads or gates on the submitted configuration.
              if (
                input.expectedRevisionId !== undefined &&
                input.expectedRevisionId !== (item.currentRevisionId ?? null)
              ) {
                return yield* new ItemConfigInvalid({
                  issues: [{ path: 'expectedRevisionId', reason: 'item-revision-conflict' }],
                })
              }
              // The submitted scoring language is normalized BEFORE anything
              // compares or gates on it: change detection, the reason gate,
              // compilation, impact and the appended revision all consume the
              // one stored form - so a client re-spelling its draft handles is
              // not a change, and a stored form re-submitted is a no-op.
              let config: ItemConfigInput | undefined
              if (input.config !== undefined) {
                const heavy = weightIssues(input.config)
                if (heavy.length > 0) return yield* new ItemConfigInvalid({ issues: heavy })
                const normalized = yield* normalizeScoringAuthoring({
                  current: current?.scoringConfig ?? null,
                  submitted: input.config.scoringConfig,
                  mint: mintRecognitionIds,
                })
                if ('issues' in normalized) {
                  return yield* new ItemConfigInvalid({ issues: normalized.issues })
                }
                config = { ...input.config, scoringConfig: normalized.config }
              }

              const fieldDiff: Record<string, unknown> = {}
              if (input.title !== undefined && input.title !== item.title) {
                fieldDiff['title'] = [item.title, input.title]
              }
              if (target.itemType !== item.itemType) {
                fieldDiff['itemType'] = [item.itemType, target.itemType]
              }
              const moved =
                input.scoreGroupId !== undefined && input.scoreGroupId !== item.scoreGroupId
              if (moved) fieldDiff['scoreGroupId'] = [item.scoreGroupId, input.scoreGroupId]
              // coming into a group without a place to stand is coming last,
              // whether the question is new or moved
              const sortOrder =
                input.sortOrder ??
                (moved
                  ? yield* nextPlaceIn(tenantId, item.batchId, input.scoreGroupId)
                  : item.sortOrder)
              if (input.maxEntries !== undefined && input.maxEntries !== item.maxEntries) {
                fieldDiff['maxEntries'] = [item.maxEntries, input.maxEntries]
              }
              if (sortOrder !== item.sortOrder) fieldDiff['sortOrder'] = [item.sortOrder, sortOrder]

              // On a running round, changing what a question is worth needs a
              // sentence saying why (assessment-design §32.8): the scoring
              // references, and which group's caps the item answers to, are
              // scoring semantics. A title is not.
              const scoringChanged =
                config !== undefined &&
                current !== null &&
                !sameJson(current.scoringConfig, config.scoringConfig)
              const semanticChange = scoringChanged || fieldDiff['scoreGroupId'] !== undefined
              const reason = input.reason?.trim() ?? ''
              // A question nobody has been asked yet has produced no facts to
              // explain (§32.60), so composing one inside a running round is
              // still just composing.
              const reasonRequired =
                locked.status === 'active' &&
                item.status !== 'draft' &&
                semanticChange &&
                reason === ''
              const asksReason = Effect.suspend(() =>
                reasonRequired
                  ? new ItemConfigInvalid({
                      issues: [{ path: 'reason', reason: 'reason-required' }],
                    })
                  : Effect.void,
              )

              // the plain fields are written only once every gate below has
              // let the save through: a pass that stops to ask must leave
              // nothing behind, and this one may stop twice
              const applyFields = Effect.suspend(() =>
                Object.keys(fieldDiff).length === 0
                  ? Effect.void
                  : updateItemFields({
                      tenantId,
                      itemId,
                      fields: {
                        ...(input.title !== undefined ? { title: input.title } : {}),
                        ...(target.itemType !== item.itemType ? { itemType: target.itemType } : {}),
                        ...(input.scoreGroupId !== undefined
                          ? { scoreGroupId: input.scoreGroupId }
                          : {}),
                        ...(input.maxEntries !== undefined ? { maxEntries: input.maxEntries } : {}),
                        sortOrder,
                      },
                    }),
              )
              if (config !== undefined) {
                const batch = yield* oneBatch(tenantId, item.batchId)
                const materialRange = deps.parseRange(String(batch!.materialRange))
                const nextPlan = yield* compiledCandidate({
                  tenantId,
                  item: target,
                  materialRange,
                  config,
                  previous: current,
                  as,
                })
                // the candidate as the administrator keeps sending it, and
                // what it resolved to - never the identities minted for it
                // on this request, which the next request mints afresh
                const candidateImpactHash = candidateImpactHashOf({
                  formConfig: input.config!.formConfig,
                  reviewPolicy: input.config!.reviewPolicy,
                  scoringIntent: input.config!.scoringConfig,
                  calculatorContract: 'plan' in nextPlan ? nextPlan.plan.calculator : null,
                })
                const currentPlan =
                  current === null ? null : yield* readScoringPlan(current).pipe(Effect.orDie)
                // Whether the arithmetic a determination meets on its own has
                // moved. Presentation, admission and the aggregator stay out:
                // renaming a fact, narrowing what may be determined, or
                // folding amounts differently changes nothing about what any
                // one determination is worth, so no trial is owed for them.
                const arithmeticMoved =
                  'plan' in nextPlan &&
                  currentPlan !== null &&
                  recognitionEvaluationHash(currentPlan) !==
                    recognitionEvaluationHash(nextPlan.plan)
                const derived =
                  deps.catalogs.itemTypes.get(target.itemType)?.interaction === 'derived'
                const counted = yield* impactUnder({
                  tenantId,
                  item: target,
                  current,
                  materialRange,
                  config,
                  nextPlan,
                  candidateImpactHash,
                  scoring: (approvedTotal) =>
                    receipt !== null && arithmeticMoved
                      ? receipt.scoring
                      : unchangedScoring(approvedTotal),
                })
                // A determination somebody already made is not something a
                // dialog can offer to handle. Scoring reads the question's
                // CURRENT plan, so a configuration the standing determinations
                // do not fit leaves those claims approved and unscorable -
                // and there is no remedy a student or a reviewer could carry
                // out. It is refused at the save, which is the only moment
                // anybody is looking (§35).
                if (counted.stranded.length > 0) {
                  return yield* new ItemConfigInvalid({
                    issues: strandingIssues(counted.stranding),
                  })
                }
                // What stands determined, and whether the candidate rule can
                // take it. The shape check above says the values still fit
                // the contract; only running the rule says whether it scores
                // them, and what it makes of them. That run is owed whenever
                // the arithmetic moved and anything stands under it, and it
                // happens outside this transaction: the pass stops here with
                // nothing written and asks for it, unless it already carries
                // the answer for exactly this state.
                const standing: StandingDetermination[] = counted.live
                  .filter((row) => row.status === 'approved' && row.recognition !== null)
                  .map((row) => ({ entryId: row.entryId, recognition: row.recognition! }))
                const trialOwed = arithmeticMoved && (standing.length > 0 || derived)
                if (
                  trialOwed &&
                  'plan' in nextPlan &&
                  currentPlan !== null &&
                  (receipt === null || receipt.token !== counted.impact.impactToken)
                ) {
                  return yield* new TrialNeeded({
                    impact: counted.impact,
                    reasonRequired,
                    trial: {
                      tenantId,
                      batchId: item.batchId,
                      itemId,
                      current: currentPlan,
                      candidate: nextPlan.plan,
                      standing,
                      derived,
                    },
                  })
                }
                // a rule that cannot take what stands is not a choice the
                // dialog can offer either: the save is refused, with the
                // counts, and the entries are named in the log
                if (trialRefuses(counted.impact.scoring)) {
                  yield* Effect.logWarning('a candidate scoring rule cannot take what stands', {
                    itemId,
                    approved: counted.impact.scoring.approved,
                    derived: counted.impact.scoring.derived,
                  })
                  return yield* new ItemScoringIncompatible({
                    itemId,
                    approved: {
                      total: counted.impact.scoring.approved.total,
                      refused: counted.impact.scoring.approved.refused,
                      executionFailed: counted.impact.scoring.approved.executionFailed,
                    },
                    derived:
                      counted.impact.scoring.derived === null
                        ? null
                        : {
                            refused: counted.impact.scoring.derived.refused,
                            executionFailed: counted.impact.scoring.derived.executionFailed,
                          },
                  })
                }
                // A save that would disturb work under way comes back with what
                // it would disturb rather than going ahead or refusing. The
                // whole transaction rolls back, so nothing was half done while
                // the question was being asked.
                // Whoever saves is asked once for all of it, the reason among it.
                if (missingDecisions(counted.impact, input.effects)) {
                  return yield* new ItemChangeDecisionRequired({
                    ...counted.impact,
                    reasonRequired,
                  })
                }
                yield* asksReason
                // and the answer is only carried out against the state it was
                // drawn from: reviewers keep working while a dialog is open
                if (
                  input.effects !== undefined &&
                  input.effects.impactToken !== counted.impact.impactToken
                ) {
                  return yield* new ItemChangeDecisionRequired({
                    ...counted.impact,
                    reasonRequired,
                  })
                }
                // claims sent back are given time to be put right in, as any
                // other claim sent back is: a choice the round's terms do not
                // take, or none where they ask for one, goes back to whoever
                // is saving, with nothing done
                let reviseBy: number | null = null
                if (input.effects !== undefined && sendsBack(counted.impact, input.effects)) {
                  const set = deadlineOf(
                    yield* responseRuleNow(tenantId, item.batchId),
                    input.effects.form?.within ?? null,
                    yield* Clock.currentTimeMillis,
                  )
                  if ('refusal' in set) {
                    return yield* new ItemConfigInvalid({
                      issues: [{ path: 'effects.form.within', reason: set.refusal }],
                    })
                  }
                  reviseBy = set.at
                }
                yield* applyFields
                const appended = yield* appendRevision({
                  tenantId,
                  item: target,
                  current,
                  materialRange,
                  config,
                  compiled: nextPlan,
                  parts: yield* partsOf(
                    { tenantId, batchId: item.batchId, itemId },
                    as,
                    config.parts,
                  ),
                  actorId: as.userId,
                  reason: input.reason ?? null,
                })
                if (appended.changed) {
                  fieldDiff['config'] = {
                    oldRevisionId: current?.id ?? null,
                    newRevisionId: appended.revisionId,
                  }
                  if (counted.impact.scoring.changed) {
                    // what the trial found, on the record beside the change
                    // it belongs to; never which determinations, and never
                    // the rule's words for them
                    fieldDiff['scoringImpact'] = {
                      approved: {
                        total: counted.impact.scoring.approved.total,
                        amountChanged: counted.impact.scoring.approved.amountChanged,
                      },
                      derived:
                        counted.impact.scoring.derived === null
                          ? null
                          : { amountChanged: counted.impact.scoring.derived.amountChanged },
                    }
                  }
                  const decided = decisionNeeded(counted.impact)
                  if (input.effects !== undefined && (decided.form || decided.review)) {
                    const result = yield* propagate({
                      tenantId,
                      item,
                      newRevisionId: appended.revisionId,
                      effects: input.effects,
                      live: counted.live,
                      rounds: counted.rounds,
                      incompatible: counted.incompatible,
                      reviseBy,
                      nextPolicy: config.reviewPolicy,
                      actorId: as.userId,
                      reason: input.reason ?? null,
                      arrived: deps.arrived,
                    })
                    // one change, one line: what was chosen, for how many, and what it did
                    Object.assign(fieldDiff, handlingNote(counted.impact, input.effects, result))
                  }
                }
              } else {
                yield* asksReason
                yield* applyFields
              }
              // an update that changed nothing leaves no event and moves no
              // counter; recordConfigChange skips the empty diff
              yield* deps.recordConfigChange(
                tenantId,
                item.batchId,
                locked.status,
                Object.keys(fieldDiff).length > 0 ? { itemId, ...fieldDiff } : {},
                as.userId,
                input.reason ?? null,
              )
              // coarse on purpose: an edit may have swept rounds and standing
              // along with the paper, and a wake-up says only "look again"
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
          ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
        )

      // The save, in as many passes as the trial needs and never more than
      // two: the first stops to ask, the trial answers outside any
      // transaction, the second carries the answer. A second pass that
      // finds the state moved asks once more - and that answer is not
      // carried out either, only reported, because the report is what the
      // administrator is owed and the next submission will ask again.
      const first = yield* Effect.result(pass(null))
      if (Result.isSuccess(first)) return first.success
      if (!(first.failure instanceof TrialNeeded)) return yield* Effect.fail(first.failure)
      const tried = yield* trialScoringImpact(runtime, first.failure.trial)
      const second = yield* Effect.result(
        pass({ token: first.failure.impact.impactToken, scoring: tried }),
      )
      if (Result.isSuccess(second)) return second.success
      if (!(second.failure instanceof TrialNeeded)) return yield* Effect.fail(second.failure)
      // the state moved while the trial ran: the answer the caller carried
      // no longer applies, so what they get is the report drawn afresh -
      // tried again, outside any transaction, and only reported
      const retried = yield* trialScoringImpact(runtime, second.failure.trial)
      return yield* new ItemChangeDecisionRequired({
        ...second.failure.impact,
        reasonRequired: second.failure.reasonRequired,
        scoring: retried,
      })
    },
  )

  return {
    createItem,

    updateItem,
  }
}
