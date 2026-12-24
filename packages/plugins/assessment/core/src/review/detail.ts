import { Effect } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { entryRevisionOf, revisionAttachmentsOf } from '../entry/db.ts'
import { roundsOfEntry } from '../entry/round-db.ts'
import { itemOf, revisionOf } from '../item/db.ts'
import { basisOf } from '../item/display.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import {
  currentRecognitionOf,
  recognitionById,
  recognitionsOfEntry,
} from '../scoring/recognition-db.ts'
import { recognitionViewOf } from '../scoring/recognition-view.ts'
import {
  recognitionFormFields,
  type RecognitionValues,
  seedFromEvidence,
} from '../scoring/recognition.ts'
import { chainNames, holderNamesAt } from './chain-db.ts'
import { escalationOpen, type ResolvedStage, stageById } from './chain.ts'
import {
  earlierConclusions,
  previousConclusion,
  revisionBefore,
  scoreGroupOf,
  siblingEntries,
} from './context-db.ts'
import {
  instanceLineageOf,
  lastRecognitionOf,
  lockedProposalOf,
  recognitionOfInstance,
  reviewEventsOf,
  type ReviewInstanceDetailRow,
  revisionPayloadOf,
} from './db.ts'
import { decisionsAt, wordEnds } from './decision.ts'
import type { ReviewDeps } from './deps.ts'
import { admittedToday } from './form-bounds.ts'
import { type PanelVoteRow, resolvedPanelOpinions } from './panel-db.ts'
import { summaryValues } from './queue.ts'
import { supplementsOf } from './supplement-db.ts'
import { unnamedUnlessOwn } from './veil.ts'
import type {
  ReviewActionsView,
  ReviewActionView,
  ReviewContextView,
  ReviewDetailView,
  ReviewStageView,
} from './views.ts'

// One round as whoever reads it is shown it, with the determination it starts
// from.

export const makeReviewDetail = (deps: ReviewDeps) => {
  /**
   * One round as a reader sees it. Naming the people at each stage costs a
   * query or two per stage, so whether to do it is the caller's: a page load
   * pays for it, the decision path does not - that one runs inside the batch
   * lock, where the critical section would otherwise grow with however many
   * stages an administrator configured, and every other reviewer in the batch
   * waits behind it.
   */
  const assembleDetail = (
    tenantId: string,
    row: ReviewInstanceDetailRow,
    view: {
      canDecide: boolean
      mayEscalate?: boolean
      resolveReviewers: boolean
      workingRecognitions?: boolean
      /**
       * Leave out who holds the steps after the one being judged at. The
       * phase decides. The steps themselves are the route's published shape
       * and stay named (§32.101): only the people standing at them are kept.
       */
      veilAhead?: boolean
      /**
       * Keep from the reader who judged the round: the round's own subject,
       * while the phase does not open `view-reviewers` (§32.85). Their own
       * acts keep their name; nobody else in the round has one.
       */
      veilReviewers?: boolean
      canCancelSupplement?: boolean
      /**
       * The caller-side half of "may answer the open ask": the subject of a
       * waiting round in a live batch. ANDed below with the ask actually
       * being open - the request itself is the capability, never a phase.
       */
      answerable?: boolean
    },
  ) =>
    Effect.gen(function* () {
      const revision = (yield* entryRevisionOf(tenantId, row.revisionId))!
      const itemRevision = yield* revisionOf(tenantId, row.itemRevisionId)
      const attachments = yield* revisionAttachmentsOf(tenantId, row.revisionId)
      const veiled = view.veilReviewers === true
      const events = yield* reviewEventsOf(tenantId, row.id)
      const recognitionContract =
        (view.workingRecognitions ?? view.canDecide)
          ? yield* revisionOf(tenantId, row.recognitionRevisionId)
          : null
      const recognitionPlan =
        recognitionContract === null
          ? null
          : yield* readScoringPlan(recognitionContract).pipe(Effect.option)
      const workingFields =
        recognitionPlan?._tag === 'Some' ? recognitionFormFields(recognitionPlan.value) : null

      const asked = yield* supplementsOf(tenantId, row.id)
      const supplements = veiled
        ? asked.map((one) => ({ ...one, requestedBy: '', requestedByName: null }))
        : asked
      const policy = row.effectivePolicy
      const everyStage = [...policy.normal, ...policy.escalation]
      const names = yield* chainNames({
        tenantId,
        nodeIds: everyStage.flatMap((stage) => (stage.nodeId === null ? [] : [stage.nodeId])),
        roleIds: everyStage.flatMap((stage) => [...stage.roleIds]),
      })
      // who is standing at each step right now: the one thing a route cannot
      // be read off its own snapshot, and the first thing anybody asks. The
      // round's own subject and author go in so a step never names somebody
      // the queue and the decision endpoint would refuse.
      const reviewersByStage = new Map<string, readonly string[]>()
      if (view.resolveReviewers && !veiled) {
        for (const stage of everyStage) {
          if (stage.nodeId === null) continue
          reviewersByStage.set(
            stage.id,
            yield* holderNamesAt({
              tenantId,
              batchId: row.batchId,
              nodeId: stage.nodeId,
              roleIds: stage.roleIds,
              subjectUserId: row.subjectUserId,
              actorId: row.actorId,
            }),
          )
        }
      }
      const here = stageById(policy, row.currentRoute, row.currentStageId)
      // The four acts, each offered or explained. Availability repeats
      // decisionsAt's arithmetic in reasons: the same facts, said to a
      // person instead of a validator.
      const offered: readonly string[] =
        !view.canDecide || here === null
          ? []
          : decisionsAt(policy, here, { mayEscalate: view.mayEscalate === true })
      const act = (may: boolean, reason: ReviewActionView['reason']): ReviewActionView =>
        may ? { state: 'available', reason: null } : { state: 'blocked', reason }
      // why escalating is off the table here, when it is: on the ladder the
      // only cause is standing at its end; off it, no route, a route this
      // person resolves to none of, or the phase
      const escalateReason: ReviewActionView['reason'] =
        row.currentRoute === 'escalation'
          ? 'route-end'
          : policy.escalation.length === 0
            ? 'no-route'
            : !escalationOpen(policy)
              ? 'route-closed'
              : 'phase-closed'
      const actions: ReviewActionsView = {
        approve: act(offered.includes('approve'), null),
        reject: act(offered.includes('reject'), null),
        escalate: act(offered.includes('escalate'), escalateReason),
        supplement: act(view.canDecide, null),
        rejectionReturns: here !== null && wordEnds(policy, here, 'reject'),
        approvalConcludes: here !== null && wordEnds(policy, here, 'approve'),
      }
      // what the concluded sittings said, for the judge now standing after
      // them; and which steps this round stepped over, off its own trail
      const opinionsByStage = view.resolveReviewers
        ? yield* resolvedPanelOpinions(tenantId, row.id)
        : new Map<string, readonly PanelVoteRow[]>()
      const conflictSkipped = new Set(
        events
          .filter((event) => event.kind === 'stage-skipped' && event.stageId !== null)
          .map((event) => event.stageId as string),
      )
      // the surroundings only a page read pays for: the decision path runs
      // inside the batch lock, where every extra query is somebody waiting
      let context: ReviewContextView | null = null
      if (view.resolveReviewers) {
        const group = yield* scoreGroupOf(tenantId, row.scoreGroupId)
        const each = (
          itemRevision?.scoringConfig as
            | { calculator?: { config?: { value?: unknown } } }
            | undefined
        )?.calculator?.config?.value
        const others = yield* siblingEntries(tenantId, row.itemId, row.participantId)
        const previous = yield* previousConclusion(tenantId, row.entryId, row.roundNo)
        const before = yield* revisionBefore(tenantId, row.entryId, revision.revisionNo)
        const older = yield* earlierConclusions(tenantId, row.entryId, row.roundNo)
        const roundNoOf = new Map(
          (yield* roundsOfEntry(tenantId, row.entryId)).map((one) => [one.id, one.roundNo]),
        )
        const determinations = yield* Effect.forEach(
          (yield* recognitionsOfEntry(tenantId, row.entryId))
            .filter((one) => one.reviewInstanceId !== row.id)
            .toReversed(),
          (one) =>
            recognitionViewOf(one, veiled).pipe(
              Effect.map((shown) => ({
                ...shown,
                roundNo:
                  one.reviewInstanceId === null
                    ? null
                    : (roundNoOf.get(one.reviewInstanceId) ?? null),
              })),
            ),
        )
        context = {
          basis: basisOf(itemRevision?.displayConfig),
          worth: {
            each: typeof each === 'string' ? each : null,
            maxEntries: row.maxEntries,
            groupName: group?.name ?? null,
            groupCap: group?.cap ?? null,
            materialRange: deps.parseRange(row.batchMaterialRange),
          },
          siblings: others.map((one) => ({
            entryId: one.entryId,
            values: summaryValues(one.formConfig, one.payload, one.displayConfig),
            status: one.status,
            current: one.entryId === row.entryId,
          })),
          previous:
            previous === null
              ? null
              : {
                  roundNo: previous.roundNo,
                  kind: previous.kind,
                  reason: previous.reason,
                  comment: previous.comment,
                  // the filer's own acts keep their name (§32.85)
                  actorName:
                    veiled && previous.actorId !== row.subjectUserId ? null : previous.actorName,
                  at: previous.createdAt,
                },
          previousRevision:
            before === undefined
              ? null
              : {
                  id: before.id,
                  revisionNo: before.revisionNo,
                  formConfig: before.formConfig,
                  payload: before.payload,
                  attachments: yield* revisionAttachmentsOf(tenantId, before.id),
                },
          // everything before the one shown in full, most recent first
          earlier: older
            .filter((one) => one.roundNo !== previous?.roundNo)
            .map(({ actorId, ...one }) =>
              veiled && actorId !== row.subjectUserId ? { ...one, actorName: null } : one,
            ),
          recognitions: determinations,
        }
      }
      const standingAt = [...policy.normal, ...policy.escalation].find(
        (stage) => stage.id === row.currentStageId,
      )
      const ahead = (stage: ResolvedStage, route: 'normal' | 'escalation') =>
        view.veilAhead === true &&
        (route === row.currentRoute
          ? standingAt !== undefined && stage.index > standingAt.index
          : route === 'escalation')
      const stageView = (stage: ResolvedStage, route: 'normal' | 'escalation'): ReviewStageView => {
        const said = opinionsByStage.get(stage.id)
        return {
          veiled: ahead(stage, route),
          id: stage.id,
          index: stage.index,
          label: stage.label,
          nodeName: stage.nodeId === null ? null : (names.nodes.get(stage.nodeId) ?? null),
          roleNames: stage.roleIds.map((roleId) => names.roles.get(roleId) ?? roleId),
          // the holders of a step still to come are the one thing the phase
          // may keep back; the step's name and place are the route itself
          reviewers:
            view.resolveReviewers && !veiled && !ahead(stage, route)
              ? (reviewersByStage.get(stage.id) ?? [])
              : null,
          // the resolution-time reasons off the snapshot, and the run-time
          // one off the round's own trail: a staffed step stepped over
          // because only conflicted people held it
          skipped: stage.skipped ?? (conflictSkipped.has(stage.id) ? 'reviewer-conflict' : null),
          opinions:
            said === undefined
              ? null
              : said.map((vote) => ({
                  who: veiled ? null : vote.voterName,
                  decision: vote.decision,
                  reason: vote.reason,
                  comment: vote.comment,
                  at: vote.createdAt,
                })),
        }
      }
      return {
        id: row.id,
        state: row.state,
        outcome: row.outcome,
        roundNo: row.roundNo,
        entryId: row.entryId,
        batchId: row.batchId,
        itemId: row.itemId,
        itemTitle: row.itemTitle,
        participantName: row.subjectName,
        businessNo: row.subjectBusinessNo,
        unitName: row.unitName,
        unitPath: row.unitPath,
        submittedAt: row.createdAt,
        completedAt: row.completedAt,
        revision: {
          revisionNo: revision.revisionNo,
          payload: revision.payload,
          note: revision.note,
          attachments,
        },
        form: { itemType: row.itemType, formConfig: itemRevision?.formConfig ?? null },
        chain: {
          route: row.currentRoute,
          stageId: row.currentStageId,
          normal: policy.normal.map((stage) => stageView(stage, 'normal')),
          escalation: policy.escalation.map((stage) => stageView(stage, 'escalation')),
        },
        actions,
        context,
        events: events.map((event) => ({
          kind: event.kind,
          ...unnamedUnlessOwn(veiled, row.subjectUserId, {
            actorId: event.actorId,
            actorName: event.actorName,
          }),
          reason: event.reason,
          comment: event.comment,
          suggestedPayload: event.suggestedPayload,
          ...(workingFields === null || event.recognitionPayload === null
            ? {}
            : {
                recognition: {
                  fields: workingFields,
                  values: event.recognitionPayload,
                  reason: event.recognitionReason,
                },
              }),

          at: event.createdAt,
        })),
        supplements,
        // Only computed for the person about to act: everyone else - the
        // subject, a reader of a decided round - gets null, which both
        // matches the field's meaning (a form to fill NOW) and keeps a
        // sitting's frozen proposal and a lower stage's determination from
        // travelling to people no rule has yet said may read them.
        recognitionForm: view.canDecide ? yield* approvalRecognitionForm(tenantId, row) : null,
        capabilities: {
          canDecide: view.canDecide,
          canCancelSupplement: view.canCancelSupplement === true,
          canAnswerSupplement:
            view.answerable === true &&
            supplements.some((supplement) => supplement.status === 'open'),
        },
      } satisfies ReviewDetailView
    })

  /**
   * The approve dialog's form: the frozen contract's fields, what they are
   * pre-filled with, and the sitting's locked text where one exists.
   *
   * Reads the same frozen revision the decision path judges under, so what
   * the screen collects is exactly what decideReview will hold it to.
   */
  const approvalRecognitionForm = (tenantId: string, row: ReviewInstanceDetailRow) =>
    Effect.gen(function* () {
      const contract = yield* revisionOf(tenantId, row.recognitionRevisionId)
      if (contract === null) return null
      const plan = yield* Effect.orDie(readScoringPlan(contract))
      const frozenFields = recognitionFormFields(plan)
      if (frozenFields === null) return null
      const seed = yield* recognitionSeed(tenantId, row.id, plan, row)
      const locked = yield* lockedProposalOf(tenantId, row.id)
      // The question may have narrowed a field since this round opened - an
      // option switched off, a bound pulled in. The decision would refuse a
      // value today's question no longer admits, so the form offers only
      // what both admit rather than letting the reviewer find out by being
      // refused. A sitting's locked text is shown as it was cast.
      const question = yield* itemOf(tenantId, row.itemId)
      const live =
        locked !== null || question === null || question.currentRevisionId === null
          ? null
          : question.currentRevisionId === contract.id
            ? null
            : yield* revisionOf(tenantId, question.currentRevisionId)
      const livePlan = live === null ? null : yield* readScoringPlan(live).pipe(Effect.option)
      const fields =
        livePlan === null || livePlan._tag !== 'Some'
          ? frozenFields
          : frozenFields.map((field) => {
              const today = Object.hasOwn(livePlan.value.recognitionSchemas, field.id)
                ? livePlan.value.recognitionSchemas[field.id]
                : undefined
              return today === undefined
                ? field
                : {
                    id: field.id,
                    schema: admittedToday(field.schema, today) as typeof field.schema,
                  }
            })
      // which filed field each determination takes its value from, and what
      // that value is: the screen marks the pair and can put the filed value
      // back after a reviewer has typed over it
      const filed = yield* filedRecognition(tenantId, plan, row)
      const sources: Record<string, string> = Object.create(null)
      for (const [recognitionId, binding] of Object.entries(plan.defaultBindings)) {
        sources[recognitionId] = binding.payloadKey
      }
      return { fields, seed, locked, filed, sources }
    })

  /**
   * What a reviewer is shown before they determine anything.
   *
   * The question is never "what was this claim last recognised as" - it is
   * "what is this round revisiting". A round that revisits a decision starts
   * from that decision; a round that is looking at a filing for the first
   * time starts from the filing.
   *
   *   the sitting's frozen proposal - a second ballot votes on the text the
   *   first one was cast on, never on a fresh reading;
   *
   *   this round's last approval - a stage inherits what the stage below
   *   determined, so a correction is not undone by climbing;
   *
   *   then, and only for a round that exists to revisit something: the
   *   determination it is revisiting. An appeal opens on the decision it
   *   contests, a re-routed round on what the round it replaced had already
   *   determined, a reopened one on what the claim stands recognised as;
   *
   *   and otherwise the filing itself, through the defaults the plan
   *   recorded.
   *
   * The last two are the whole point of reading `origin`. Inheriting from
   * the claim's standing determination unconditionally would be just as
   * wrong in the other direction: a student sent away to fix their evidence
   * files new material and resubmits, and the first person to read the new
   * material would be handed the level determined from the old.
   */
  /**
   * What the filing itself says each determination should be, through the
   * defaults the plan recorded - whatever the round opens on.
   *
   * Read the way this round reads it: the filing may have been written
   * against an older form, and the round judges it under the current one,
   * so the defaults come from the carried material rather than from the
   * original answer to a question that has since changed.
   */
  const filedRecognition = (
    tenantId: string,
    plan: ScoringPlan,
    row: {
      readonly revisionId: string
      readonly itemType: string
      readonly recognitionRevisionId: string
    },
  ) =>
    Effect.gen(function* () {
      const filing = yield* revisionPayloadOf(tenantId, row.revisionId)
      const driver = deps.itemTypes.get(row.itemType)
      const written =
        filing.itemRevisionId === null || driver?.projectPayload === undefined
          ? null
          : yield* revisionOf(tenantId, filing.itemRevisionId)
      const judged = yield* revisionOf(tenantId, row.recognitionRevisionId)
      const carried =
        written === null || judged === null || driver?.projectPayload === undefined
          ? filing.payload
          : driver.projectPayload(written.formConfig, judged.formConfig, filing.payload)
      return seedFromEvidence(plan, carried)
    })

  const recognitionSeed = (
    tenantId: string,
    instanceId: string,
    plan: ScoringPlan,
    row: {
      readonly entryId: string
      readonly revisionId: string
      readonly itemType: string
      readonly recognitionRevisionId: string
      readonly origin: 'initial' | 'appeal' | 'reopen' | 'reroute'
      readonly appealedInstanceId: string | null
      readonly appealedRecognitionId: string | null
      readonly appealedEventId: string | null
      readonly supersedesInstanceId: string | null
    },
  ) =>
    Effect.gen(function* () {
      const locked = yield* lockedProposalOf(tenantId, instanceId)
      if (locked !== null) return locked.values
      const said = yield* lastRecognitionOf(tenantId, instanceId)
      if (said !== null) return said
      const revisited = yield* revisitedRecognition(tenantId, row)
      if (revisited !== null) return revisited
      return yield* filedRecognition(tenantId, plan, row)
    })

  /**
   * The determination this round exists to revisit, if it exists to revisit
   * one at all.
   *
   * An appeal names the conclusion it contests, and so does a staff
   * reopening, which contests it on the participant's behalf. A re-route
   * names the round it replaced, and walks back through a chain of them -
   * an administrator may move an open round more than once - to whatever the
   * last of them determined. A first look at a filing revisits nothing.
   */
  const revisitedRecognition = (
    tenantId: string,
    row: {
      readonly entryId: string
      readonly revisionId: string
      readonly origin: 'initial' | 'appeal' | 'reopen' | 'reroute'
      readonly appealedInstanceId: string | null
      readonly appealedRecognitionId: string | null
      readonly appealedEventId: string | null
      readonly supersedesInstanceId: string | null
    },
  ): Effect.Effect<RecognitionValues | null, QueryFailed, Orm> =>
    Effect.gen(function* () {
      if (row.origin === 'initial') return null
      // A moved round first asks the rounds it replaced: a re-route may
      // have interrupted a ladder mid-climb, and a correction a stage below
      // had already made is the most recent word - more recent than whatever
      // the round originally opened on. This holds for a re-routed appeal
      // exactly as for a re-routed first look.
      let previous = row.supersedesInstanceId
      const walked = new Set<string>()
      while (previous !== null && !walked.has(previous)) {
        walked.add(previous)
        const said = yield* lastRecognitionOf(tenantId, previous)
        if (said !== null) return said
        const older = yield* instanceLineageOf(tenantId, previous)
        previous = older === null ? null : older.supersedesInstanceId
      }
      if (row.origin === 'appeal' || row.origin === 'reopen') {
        // The round wrote down what it is contesting; the seed follows that
        // pointer and nothing else. An appeal against a determination made
        // without a round - an administrative record, a re-determination -
        // names the determination itself, and inheriting anything other than
        // exactly it would let "approve as it stands" quietly stand for
        // something the office never wrote.
        if (row.appealedRecognitionId !== null) {
          const named = yield* recognitionById(tenantId, row.entryId, row.appealedRecognitionId)
          return named === null ? null : named.values
        }
        if (row.appealedInstanceId !== null) {
          const contested = yield* recognitionOfInstance(tenantId, row.appealedInstanceId)
          if (contested !== null) return contested
        } else if (row.appealedEventId === null) {
          return null
        }
        // The contested conclusion determined nothing - a rejection, or a
        // revocation. If
        // the claim still stands on a determination made about THIS filing,
        // that is the word being revisited; a determination made about an
        // older filing is about material this round is not looking at, and
        // reading it here would write the old material's conclusion onto
        // the new. Then the seed falls through to the filing itself.
        const standing = yield* currentRecognitionOf(tenantId, row.entryId)
        return standing !== null && standing.entryRevisionId === row.revisionId
          ? standing.values
          : null
      }
      return null
    })

  return {
    assembleDetail,
    recognitionSeed,
  }
}

export type ReviewDetail = ReturnType<typeof makeReviewDetail>
