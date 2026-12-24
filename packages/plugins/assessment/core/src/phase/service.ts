import { Clock, Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { AccessReading } from '../access/reading.ts'
import { MAX_PLAN_PHASES } from '../api/limits.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import {
  lockBatch,
  oneBatch,
  rosterAnchors,
  setCurrentPhase,
  updateBatchFields,
} from '../batch/db.ts'
import { recordConfigChange } from '../batch/detail.ts'
import { batchWithinReach } from '../batch/visibility.ts'
import { groupBy } from '../db/rows.ts'
import { db } from '../db/sql.ts'
import {
  AdvanceInvalid,
  type AdvancePhaseError,
  BatchNoParticipants,
  BatchNotFound,
  BatchReadOnly,
  PhaseNotFound,
  PlanInvalid,
  type ReplacePlanError,
  type SchedulePhaseError,
  TemplateNotFound,
} from '../errors.ts'
import { groupsOf as groupRowsOf } from '../item/group-db.ts'
import { itemsOf as itemRowsOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import {
  OFFERED_PHASE_CODES,
  type PhaseGatedCode,
  REVIEW_ACTION_CODES,
} from '../permission-codes.ts'
import { PARTICIPANT_ACTION_CODES } from '../permissions.ts'
import { activeParticipantByUser } from '../roster/db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import {
  batchesWithDueBoundaries,
  batchItemIds,
  batchParticipantIds,
  deletePhases,
  insertPhaseEvent,
  listPhaseRows,
  nextDueBoundaryAt,
  scopesForBatch,
  setPhaseActual,
  updatePhaseFields,
} from './db.ts'
import {
  applyToPlan,
  type EditWarning,
  reviewInsertion,
  reviewPlan,
  reviewPlanEdit,
} from './engine/edits.ts'
import { effectiveState } from './engine/queue.ts'
import { deriveTimeline, type TimelineEntry } from './engine/timeline.ts'
import type { EpochMillis } from './engine/types.ts'
import type { ActionDecision, GateContext, GateDecision } from './gate.ts'
import type { PhaseGates } from './gates.ts'
import {
  fieldEditsOf,
  type PhaseSpecInput,
  planFingerprintOf,
  type PlanPhase,
  type PlanRefusal,
  planTooLong,
  readPlan,
  scopeRefusals,
  specOver,
  specToEngine,
  toSnapshots,
  writePlanOrder,
} from './plan.ts'
import { decide, effectivePhaseIndex, gateView, ratifyPending } from './standing.ts'
import { oneTemplate } from './template-db.ts'

// The stages of a round: planning them, moving through them, and the clock that
// moves them by itself.

/**
 * A stage as a timeline says it, with what it narrows filing to: the items
 * it alone opens (null when it opens every item) and whether it admits only
 * some of the roster. The items are the ones anybody outside the office can
 * see - a question still being composed has no name to give yet. Of the
 * people it admits, the reader is told only about themselves: whether they
 * are among them, and nothing about anybody else.
 */
export interface TimelineStage extends TimelineEntry {
  /**
   * Whether the stage opens reviewing: the review gate asks only the
   * stage's profile, because review work is never scoped (phase/gate.ts).
   */
  readonly reviewing: boolean
  readonly submitting: boolean
  readonly recording: boolean
  readonly operations: readonly PhaseGatedCode[]
  readonly scope: {
    readonly items: readonly { readonly id: string; readonly title: string }[] | null
    readonly participantsLimited: boolean
    /**
     * Whether the reader is among the people the stage admits; null when it
     * admits everybody, or the reader is not on the round's roster.
     */
    readonly includesReader: boolean | null
  }
}

/**
 * A batch's questions in the order its paper reads: down the section tree,
 * each section's own questions before the sections inside it, which is the
 * order the item structure draws them in. The rows come ordered within each
 * section only, so two sections' first questions would otherwise come
 * before either's second.
 */
const inPaperOrder = <I extends { readonly id: string; readonly scoreGroupId: string }>(
  groups: readonly { readonly id: string; readonly parentGroupId: string | null }[],
  items: readonly I[],
): readonly I[] => {
  const inside = new Map<string | null, string[]>()
  for (const group of groups) {
    const held = inside.get(group.parentGroupId)
    if (held === undefined) inside.set(group.parentGroupId, [group.id])
    else held.push(group.id)
  }
  const ordered: I[] = []
  const walked = new Set<string>()
  const walk = (groupId: string) => {
    if (walked.has(groupId)) return
    walked.add(groupId)
    for (const item of items) if (item.scoreGroupId === groupId) ordered.push(item)
    for (const child of inside.get(groupId) ?? []) walk(child)
  }
  for (const root of inside.get(null) ?? []) walk(root)
  // a question under no section the tree reaches still has its place, last
  const placed = new Set(ordered.map((item) => item.id))
  return [...ordered, ...items.filter((item) => !placed.has(item.id))]
}

const FORCE_ADVANCE = 'assessment.batch.force-advance'

/** what one sweep of the clock-crossed boundaries did */
export interface SweepReport {
  /** batches the candidate query offered */
  readonly scanned: number
  /** boundaries this sweep was the one to write down */
  readonly ratified: number
}

/**
 * How many batches one sweep will take. A ceiling rather than a page: the
 * next sweep is a minute away and picks up whatever is left, so a backlog
 * drains instead of holding one transaction open across a whole tenant.
 */
const SWEEP_BATCH_LIMIT = 200

export interface PhaseMethods {
  readonly getPlan: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<readonly PlanPhase[], BatchNotFound | AccessDenied>
  readonly replacePlan: (
    tenantId: string,
    batchId: string,
    body: {
      fromTemplateId?: string
      specs?: readonly PhaseSpecInput[]
      /** the plan the specs were edited from; a changed plan is refused */
      expectedFingerprint?: string
    },
    as: Principal,
  ) => Effect.Effect<
    { phases: readonly PlanPhase[]; warnings: readonly EditWarning[] },
    ReplacePlanError
  >
  readonly schedulePhase: (
    tenantId: string,
    batchId: string,
    phaseId: string,
    plannedEntryAt: EpochMillis | null,
    as: Principal,
  ) => Effect.Effect<readonly PlanPhase[], SchedulePhaseError>
  readonly advancePhase: (
    tenantId: string,
    batchId: string,
    input: { to: string; force?: boolean; reason?: string },
    as: Principal,
  ) => Effect.Effect<readonly PlanPhase[], AdvancePhaseError>
  readonly timeline: (
    tenantId: string,
    batchId: string,
    /** who is reading it, for the one fact about themselves it carries */
    readerId?: string,
  ) => Effect.Effect<readonly TimelineStage[], BatchNotFound>
  readonly gate: (
    tenantId: string,
    batchId: string,
    code: string,
    ctx?: GateContext,
  ) => Effect.Effect<GateDecision, BatchNotFound>
  readonly authorizeEntryAction: (
    principal: Principal,
    code: string,
    batchId: string,
    ctx?: GateContext,
  ) => Effect.Effect<ActionDecision, BatchNotFound>
  readonly itemOptions: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      orgTypes: readonly { id: string; name: string }[]
      roles: readonly { id: string; name: string }[]
    },
    BatchNotFound | AccessDenied
  >
  /**
   * The next instant any active batch's diary commits to, or null.
   *
   * For the scheduler's alarm, and nothing else: the answer is already
   * stale the moment it returns, which is fine for deciding how long to
   * sleep and for nothing that decides state.
   */
  readonly nextDueBoundary: Effect.Effect<number | null>
  /**
   * Ratifies every boundary the clock has crossed, across tenants.
   *
   * The scheduler's whole job, as a service method so the fiber owns only
   * cadence. It acts as the system rather than for a principal: no
   * authorization is consulted because nothing is being decided - the
   * boundaries already took effect when the clock passed them, and this
   * writes down what is already true.
   */
  readonly sweepDueBoundaries: Effect.Effect<SweepReport>
}

export const makePhaseMethods = (
  { withDb, rbac }: ServiceContext,
  { batchAuthority }: AccessReading,
  { requireRosterReach }: BatchAuthority,
  { authorizeAction }: PhaseGates,
): PhaseMethods => {
  return {
    getPlan: Effect.fn('Assessment.getPlan')(function* (tenantId, batchId, as) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      yield* requireRosterReach(as, tenantId, batchId)
      return yield* dieQuery(withDb(readPlan(tenantId, batchId)))
    }),

    replacePlan: Effect.fn('Assessment.replacePlan')(function* (tenantId, batchId, body, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* requireRosterReach(as, tenantId, batchId)
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            const draft = locked.status === 'draft'
            const rows = yield* readPlan(tenantId, batchId)
            const existingById = new Map(rows.map((row) => [row.id, row]))
            const participants = yield* batchParticipantIds(tenantId, batchId)
            const batchItems = yield* batchItemIds(tenantId, batchId)
            const now = yield* Clock.currentTimeMillis
            const actorId = as.userId

            if (body.fromTemplateId !== undefined) {
              // application is a copy with provenance; only a plan nobody
              // lives in yet may be replaced wholesale
              if (!draft) {
                return yield* new PlanInvalid({
                  refusals: [{ reason: 'template-requires-draft', phaseId: null }],
                })
              }
              const template = yield* oneTemplate(tenantId, body.fromTemplateId)
              if (!template) return yield* new TemplateNotFound()
              // a phase template describes one phase's options, not a plan;
              // only a timeline may replace the timeline
              if (template.kind !== 'timeline') {
                return yield* new PlanInvalid({
                  refusals: [{ reason: 'template-not-a-timeline', phaseId: null }],
                })
              }
              // a timeline template adds its phases to the end of the plan,
              // unscheduled: it says which business states usually follow one
              // another, never when this batch reaches them (32.41)
              const added = template.phases as unknown as readonly PhaseSpecInput[]
              // each template fits on its own; appended to what is already
              // there, it may not
              if (rows.length + added.length > MAX_PLAN_PHASES) return yield* planTooLong()
              const review = reviewPlan(added.map(specToEngine))
              if (review.refusals.length > 0) {
                return yield* new PlanInvalid({ refusals: review.refusals })
              }
              // the existing rows are re-stated only to hold their places
              // ahead of the appended ones; what this projection leaves out
              // keeps the value already stored (specOver), because appending
              // a template is not an edit of the phases already there
              const kept = rows.map((row): PhaseSpecInput => ({
                id: row.id,
                phaseKey: row.phaseKey,
                displayName: row.displayName,
                description: row.description,
                permissionProfile: row.permissionProfile,
              }))
              yield* writePlanOrder(tenantId, batchId, [...kept, ...added], existingById, {
                events: false,
                actorId,
                provenance: template,
              })
              yield* announce(tenantId, batchId, [{ kind: 'plan-changed' }])
              const phases = yield* readPlan(tenantId, batchId)
              return { phases, warnings: review.warnings }
            }

            const specs = body.specs ?? []
            // whichever way the plan is written, what it holds afterwards is
            // what was submitted
            if (specs.length > MAX_PLAN_PHASES) return yield* planTooLong()
            // A whole-plan write restates every phase, so one composed over a
            // plan somebody has since changed would put the old plan back:
            // their new phase deleted, a stage's actions reverted, and nobody
            // told. The editor names the plan it started from.
            if (
              body.expectedFingerprint !== undefined &&
              body.expectedFingerprint !== planFingerprintOf(rows)
            ) {
              return yield* new PlanInvalid({
                refusals: [{ reason: 'plan-changed', phaseId: null }],
              })
            }
            const unknown = specs.find(
              (spec) => spec.id !== undefined && !existingById.has(spec.id),
            )
            if (unknown) {
              return yield* new PlanInvalid({
                refusals: [{ reason: 'phase-not-found', phaseId: unknown.id! }],
              })
            }
            // One phase, named twice. writePlanOrder finalizes ordinals by
            // spec index, so the second mention overwrites the first and the
            // row lands wherever it was last named - past rows that were
            // never scheduled, which is the corrupt shape normalizePlan
            // refuses to read. Naming each phase once is also what makes the
            // prefix comparison below total: every committed id is present,
            // present once, and the first ones are in their committed order.
            const named = new Set<string>()
            const duplicated: PlanRefusal[] = []
            for (const [index, spec] of specs.entries()) {
              if (spec.id === undefined) continue
              if (named.has(spec.id))
                duplicated.push({ reason: 'phase-duplicated', phaseId: spec.id, index })
              named.add(spec.id)
            }
            if (duplicated.length > 0) return yield* new PlanInvalid({ refusals: duplicated })

            if (draft) {
              // a draft plan is replaced as a whole: ids are kept where
              // given, rows absent from the submission go away
              const review = reviewPlan(specs.map(specToEngine))
              const scoped = scopeRefusals(specs, existingById, participants, batchItems, new Set())
              if (review.refusals.length + scoped.length > 0) {
                return yield* new PlanInvalid({ refusals: [...review.refusals, ...scoped] })
              }
              const submitted = new Set(
                specs.flatMap((spec) => (spec.id !== undefined ? [spec.id] : [])),
              )
              yield* deletePhases(
                tenantId,
                batchId,
                [...existingById.keys()].filter((id) => !submitted.has(id)),
              )
              yield* writePlanOrder(tenantId, batchId, specs, existingById, {
                events: false,
                actorId,
              })
              // the timetable was restructured; same wake-up as a schedule
              // edit, because the same readers hold the same stale answer
              yield* announce(tenantId, batchId, [{ kind: 'plan-changed' }])
              const phases = yield* readPlan(tenantId, batchId)
              return { phases, warnings: review.warnings }
            }

            // Active: a surgical diff. Nothing is removed or reordered,
            // triggers and keys hold still; fields change and phases insert
            // under the engine's rules, reviewed against the plan as it
            // becomes.
            const refusals: PlanRefusal[] = []
            const warnings: EditWarning[] = []
            const submittedIds = specs.flatMap((spec) => (spec.id !== undefined ? [spec.id] : []))
            // structure is free where nothing has been promised: the phases
            // that carry a time keep their order and their existence, and the
            // unscheduled suffix behind them may be rewritten at will (32.41)
            const committed = rows.filter(
              (row) => row.actualEntryAt !== null || row.plannedEntryAt !== null,
            )
            for (const row of committed) {
              if (!submittedIds.includes(row.id)) {
                refusals.push({ reason: 'phase-removed', phaseId: row.id })
              }
            }
            const committedIds = committed.map((row) => row.id)
            // the scheduled phases keep their order and their place at the
            // front. Comparing them only against each other let an unscheduled
            // row be interleaved among them, and writePlanOrder then wrote the
            // ordinals as submitted: the result is a plan normalizePlan calls
            // corrupt, which kills every read of the batch and of every list
            // it appears in, and which this endpoint can no longer be used to
            // repair. So the refusal has to come before the write.
            if (
              JSON.stringify(submittedIds.slice(0, committedIds.length)) !==
              JSON.stringify(committedIds)
            ) {
              refusals.push({ reason: 'reorder-not-allowed', phaseId: null })
            }
            if (refusals.length > 0) return yield* new PlanInvalid({ refusals })

            const effective = effectiveState(toSnapshots(rows), now)
            const endedIds = new Set(
              rows.filter((_, index) => index < effective.index).map((row) => row.id),
            )
            refusals.push(...scopeRefusals(specs, existingById, participants, batchItems, endedIds))

            let working = toSnapshots(rows)
            for (const [index, spec] of specs.entries()) {
              if (spec.id !== undefined) {
                const existing = existingById.get(spec.id)!
                if (spec.phaseKey !== existing.phaseKey) {
                  refusals.push({ reason: 'phase-key-immutable', phaseId: spec.id })
                }
                for (const edit of fieldEditsOf(existing, spec)) {
                  const review = reviewPlanEdit(working, now, edit)
                  refusals.push(...review.refusals)
                  warnings.push(...review.warnings)
                  if (review.refusals.length === 0) working = applyToPlan(working, edit)
                }
              } else {
                const engineSpec = specToEngine(spec)
                const review = reviewInsertion(working, now, index, engineSpec)
                refusals.push(...review.refusals.map((refusal) => ({ ...refusal, index })))
                warnings.push(...review.warnings.map((warning) => ({ ...warning, index })))
                if (review.refusals.length === 0) {
                  working = [
                    ...working.slice(0, index),
                    {
                      id: `#inserted-${index}`,
                      ordinal: index,
                      phaseKey: engineSpec.phaseKey,
                      displayName: engineSpec.displayName,
                      description: engineSpec.description ?? '',
                      entryNote: engineSpec.entryNote ?? '',
                      plannedEntryAt: null,
                      actualEntryAt: null,
                      permissionProfile: engineSpec.permissionProfile ?? [],
                    },
                    ...working.slice(index),
                  ]
                }
              }
            }
            if (refusals.length > 0) return yield* new PlanInvalid({ refusals })

            // rows dropped from the unscheduled suffix go away, the way they
            // do in a draft: nothing was promised about them
            const kept = new Set(submittedIds)
            yield* deletePhases(
              tenantId,
              batchId,
              rows.flatMap((row) => (kept.has(row.id) ? [] : [row.id])),
            )
            yield* writePlanOrder(tenantId, batchId, specs, existingById, {
              events: true,
              actorId,
            })

            // a plan change on an active batch is a configuration change:
            // one event, one counter move, same door as every other config
            const editedIds = specs.flatMap((spec) => {
              if (spec.id === undefined) return []
              const existing = existingById.get(spec.id)!
              const over = specOver(spec, existing)
              const fieldsChanged = fieldEditsOf(existing, spec).length > 0
              const scopesChanged =
                JSON.stringify(over.itemScope) !== JSON.stringify(existing.itemScope) ||
                JSON.stringify(over.participantScope) !== JSON.stringify(existing.participantScope)
              return fieldsChanged || scopesChanged ? [spec.id] : []
            })
            const insertedKeys = specs.flatMap((spec) =>
              spec.id === undefined ? [spec.phaseKey] : [],
            )
            if (editedIds.length + insertedKeys.length > 0) {
              yield* recordConfigChange(
                tenantId,
                batchId,
                locked.status,
                { phasePlan: { edited: editedIds, inserted: insertedKeys } },
                actorId,
                null,
              )
            }
            // What a stage opens - its permissions, and to which questions
            // and people - is what every screen reads to say what somebody
            // may do now and what they will be able to do later. Changing it
            // moves that answer for everyone in the round, which is the
            // wake-up that re-reads everything, not only the timetable's: a
            // participant's filing key stayed shut after the stage in hand
            // was opened to filing, until the page was reloaded.
            const openingsChanged =
              insertedKeys.length > 0 ||
              rows.some((row) => !kept.has(row.id)) ||
              specs.some((spec) => {
                if (spec.id === undefined) return false
                const existing = existingById.get(spec.id)!
                const over = specOver(spec, existing)
                return (
                  JSON.stringify(over.permissionProfile) !==
                    JSON.stringify(existing.permissionProfile) ||
                  JSON.stringify(over.itemScope) !== JSON.stringify(existing.itemScope) ||
                  JSON.stringify(over.participantScope) !==
                    JSON.stringify(existing.participantScope)
                )
              })
            yield* announce(tenantId, batchId, [
              { kind: 'plan-changed' },
              ...(openingsChanged ? [{ kind: 'phase-changed' as const }] : []),
            ])
            const phases = yield* readPlan(tenantId, batchId)
            return { phases, warnings }
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    /**
     * Commits or withdraws one phase's time. The plan's shape does the
     * deciding: a time may only be committed to the first phase that has
     * none, and only withdrawn from the last that has one - so the plan is
     * always an entered prefix, a scheduled prefix and an unscheduled
     * suffix, which is a sentence a screen can say out loud (32.41).
     */
    schedulePhase: Effect.fn('Assessment.schedulePhase')(
      function* (tenantId, batchId, phaseId, plannedEntryAt, as) {
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const locked = yield* lockBatch(tenantId, batchId, as)
              if (!locked) return yield* new BatchNotFound()
              yield* requireRosterReach(as, tenantId, batchId)
              if (locked.status === 'archived') return yield* new BatchReadOnly()
              const now = yield* Clock.currentTimeMillis
              const plan = toSnapshots(yield* listPhaseRows(tenantId, batchId))
              if (!plan.some((phase) => phase.id === phaseId)) return yield* new PhaseNotFound()
              // the clock first, so a boundary that already fired is history
              // rather than something still being scheduled
              yield* ratifyPending(tenantId, batchId, plan, now)
              const current = toSnapshots(yield* listPhaseRows(tenantId, batchId))
              const review = reviewPlanEdit(current, now, {
                kind: 'set-planned',
                phaseId,
                plannedEntryAt,
              })
              if (review.refusals.length > 0) {
                return yield* new PlanInvalid({ refusals: review.refusals })
              }
              // The first time somebody puts a phase in the diary, the batch
              // stops being a draft. Nothing is created here: the roster and
              // the access baseline were settled when the batch was created,
              // so this only checks that there is somebody to enroll and puts
              // the batch into service.
              if (locked.status === 'draft' && plannedEntryAt !== null) {
                if ((yield* rosterAnchors(tenantId, batchId)).length === 0) {
                  return yield* new BatchNoParticipants()
                }
                yield* updateBatchFields(tenantId, batchId, { status: 'active' })
              }
              yield* updatePhaseFields(tenantId, phaseId, { plannedEntryAt })
              yield* insertPhaseEvent({
                tenantId,
                phaseId,
                kind: plannedEntryAt === null ? 'unscheduled' : 'scheduled',
                plannedAt: plannedEntryAt,
                actorId: as.userId,
              })
              // the timetable moved: screens showing it re-read, and the
              // scheduler re-aims its alarm at whatever is now next
              yield* announce(tenantId, batchId, [{ kind: 'plan-changed' }])
              // And withdrawing the last of them releases it again. Only a
              // batch that never actually entered a phase can go back: once
              // something has happened, it happened. The roster stays - a
              // draft has one too now, and throwing it away would lose
              // whatever the administrator had adjusted on it.
              if (plannedEntryAt === null && locked.status === 'active') {
                const after = yield* listPhaseRows(tenantId, batchId)
                const running = after.some(
                  (row) => row.actualEntryAt !== null || row.plannedEntryAt !== null,
                )
                if (!running) {
                  yield* updateBatchFields(tenantId, batchId, { status: 'draft' })
                }
              }
              yield* recordConfigChange(
                tenantId,
                batchId,
                locked.status,
                { phaseSchedule: { phaseId, plannedEntryAt } },
                as.userId,
                null,
              )
              return yield* readPlan(tenantId, batchId)
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    advancePhase: Effect.fn('Assessment.advancePhase')(function* (tenantId, batchId, input, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* requireRosterReach(as, tenantId, batchId)
            if (locked.status === 'archived') {
              return yield* new AdvanceInvalid({ reason: 'batch-not-active' })
            }
            const now = yield* Clock.currentTimeMillis
            const plan = toSnapshots(yield* listPhaseRows(tenantId, batchId))
            const targetIndex = plan.findIndex((phase) => phase.id === input.to)
            if (targetIndex === -1) return yield* new PhaseNotFound()
            const target = plan[targetIndex]!
            // Starting the first phase by hand is the other half of the same
            // commitment a first schedule makes: the batch runs from here.
            // What it runs on - the roster, the access baseline - has existed
            // since it was created.
            if (locked.status === 'draft') {
              if (targetIndex !== 0) {
                return yield* new AdvanceInvalid({ reason: 'batch-not-active' })
              }
              if ((yield* rosterAnchors(tenantId, batchId)).length === 0) {
                return yield* new AdvanceInvalid({ reason: 'batch-not-active' })
              }
              yield* updateBatchFields(tenantId, batchId, { status: 'active' })
            }

            // the clock's crossings are ratified first, so "next" means next
            const { state } = yield* ratifyPending(tenantId, batchId, plan, now)
            if (targetIndex !== state.index + 1) {
              return yield* new AdvanceInvalid({ reason: 'target-not-next' })
            }
            // entering a phase that has a time by hand overrides its own
            // clock; that is the forced path, and it must say why. An
            // unscheduled phase has promised nobody anything, so entering it
            // now is simply how a batch is moved along
            if (target.plannedEntryAt !== null && input.force !== true) {
              return yield* new AdvanceInvalid({ reason: 'force-required' })
            }
            if (input.force === true) {
              // Measured the way managing the round is: over the units it
              // is run from and the place everybody on it stood when they
              // were taken on. Asked of each unit's live position instead,
              // one unit moved to another college mid-round left the
              // administrators who still ran the round unable to force it.
              // A round with no units and nobody on it is nobody's in
              // particular, so only authority over the whole tenant reaches
              // it - never "holds the permission somewhere".
              const held = yield* rbac.listAuthorizedScope(as, FORCE_ADVANCE)
              if (!((yield* batchWithinReach(tenantId, batchId, held)) ?? held.tenantWide)) {
                return yield* new AccessDenied({ reason: FORCE_ADVANCE })
              }
              if (input.reason === undefined || input.reason.trim() === '') {
                return yield* new AdvanceInvalid({ reason: 'reason-required' })
              }
            }

            yield* setPhaseActual(tenantId, target.id, now)
            yield* insertPhaseEvent({
              tenantId,
              phaseId: target.id,
              kind: 'entered',
              actualAt: now,
              processedAt: now,
              actorId: as.userId,
              reason: input.reason ?? null,
            })
            yield* setCurrentPhase(tenantId, batchId, target.id)
            yield* announce(tenantId, batchId, [{ kind: 'phase-changed' }])

            return yield* readPlan(tenantId, batchId)
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    timeline: Effect.fn('Assessment.timeline')(function* (tenantId, batchId, readerId) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      const now = yield* Clock.currentTimeMillis
      const plan = toSnapshots(yield* dieQuery(withDb(listPhaseRows(tenantId, batchId))))
      const stages = deriveTimeline(
        plan,
        now,
        yield* dieQuery(withDb(effectivePhaseIndex(tenantId, batch, plan, now))),
      )
      const scopes = yield* dieQuery(withDb(scopesForBatch(tenantId, batchId)))
      const itemsOfPhase = groupBy(
        scopes.items,
        (entry) => entry.phaseId,
        (entry) => entry.itemId,
      )
      const limited = new Set(scopes.participants.map((entry) => entry.phaseId))
      // Both sources describe batch qualification independently of the
      // current phase, so the reader can also inspect past and future ones.
      const [reader, staff] =
        readerId === undefined
          ? ([null, new Set<string>()] as const)
          : yield* Effect.all([
              dieQuery(withDb(activeParticipantByUser(tenantId, batchId, readerId))),
              batchAuthority(tenantId, batchId, readerId),
            ])
      const ownActions = new Set<string>(PARTICIPANT_ACTION_CODES)
      const reviewActions = new Set<string>(REVIEW_ACTION_CODES)
      const admitsReader = new Set(
        reader === null
          ? []
          : scopes.participants
              .filter((entry) => entry.participantId === reader.id)
              .map((entry) => entry.phaseId),
      )
      // the paper, in its own order, only when some stage names a question
      const paper =
        scopes.items.length === 0
          ? []
          : inPaperOrder(
              yield* dieQuery(withDb(groupRowsOf(tenantId, batchId))),
              yield* dieQuery(withDb(itemRowsOf(tenantId, batchId))),
            ).filter((item) => item.status !== 'draft')
      const profiles = new Map(plan.map((phase) => [phase.id, phase.permissionProfile]))
      return stages.map((stage): TimelineStage => {
        const named = itemsOfPhase.get(stage.phaseId)
        const profile = profiles.get(stage.phaseId) ?? []
        return {
          ...stage,
          reviewing: profile.includes('assessment.review.process'),
          submitting: profile.includes('assessment.entry.submit'),
          recording: profile.includes('assessment.entry.record'),
          operations: OFFERED_PHASE_CODES.filter((code) => {
            if (!profile.includes(code)) return false
            if (ownActions.has(code)) {
              return (
                reader !== null &&
                // Entry actions (unlike reading review history) are subject
                // to this stage's participant allowance.
                (!code.startsWith('assessment.entry.') ||
                  !limited.has(stage.phaseId) ||
                  admitsReader.has(stage.phaseId))
              )
            }
            return staff.has(reviewActions.has(code) ? 'assessment.review.process' : code)
          }),
          scope: {
            items:
              named === undefined
                ? null
                : paper
                    .filter((item) => named.includes(item.id))
                    .map((item) => ({ id: item.id, title: item.title })),
            participantsLimited: limited.has(stage.phaseId),
            includesReader:
              reader === null || !limited.has(stage.phaseId)
                ? null
                : admitsReader.has(stage.phaseId),
          },
        }
      })
    }),

    gate: Effect.fn('Assessment.gate')(function* (tenantId, batchId, code, ctx) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      const now = yield* Clock.currentTimeMillis
      const view = yield* dieQuery(withDb(gateView(tenantId, batch, now)))
      return decide(view, code, ctx)
    }),

    authorizeEntryAction: authorizeAction,

    /**
     * What a question's configuration may point at: the tenant's unit types
     * for the review stage's level, and the active org roles that can hold
     * it. Served here so the configuration screen needs no authority over
     * the organization domain beyond running its own batch.
     */
    itemOptions: Effect.fn('Assessment.itemOptions')(function* (tenantId, batchId, as) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      yield* requireRosterReach(as, tenantId, batchId)
      const orgTypes = yield* dieQuery(
        withDb(
          db.query((k) =>
            k
              .selectFrom('OrgType')
              .select(['id', 'name'])
              .where('tenantId', '=', tenantId)
              .orderBy('name')
              .execute(),
          ),
        ),
      )
      const roles = yield* dieQuery(
        withDb(
          db.query((k) =>
            k
              .selectFrom('Role')
              .select(['id', 'name'])
              .where('tenantId', '=', tenantId)
              .where('kind', '=', 'org')
              .where('status', '=', 'active')
              .orderBy('name')
              .execute(),
          ),
        ),
      )
      return {
        orgTypes: orgTypes.map((row) => ({ id: row.id, name: row.name })),
        roles: roles.map((row) => ({ id: row.id, name: row.name })),
      }
    }),

    nextDueBoundary: withDb(nextDueBoundaryAt).pipe(
      Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      Effect.withSpan('Assessment.nextDueBoundary'),
    ),

    sweepDueBoundaries: Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      // One candidate query, then one transaction per batch. Sweeping every
      // due batch in a single transaction would hold a lock across tenants
      // for as long as the slowest one takes; per batch, a failure costs that
      // batch this minute and nothing else.
      const candidates = yield* dieQuery(withDb(batchesWithDueBoundaries(now, SWEEP_BATCH_LIMIT)))
      let ratified = 0
      for (const candidate of candidates) {
        ratified += yield* withDb(
          transaction(
            Effect.gen(function* () {
              const locked = yield* lockBatch(candidate.tenantId, candidate.id, null)
              // gone or no longer active since the candidate query read it
              if (!locked || locked.status !== 'active') return 0
              const plan = toSnapshots(yield* listPhaseRows(candidate.tenantId, candidate.id))
              const swept = yield* ratifyPending(candidate.tenantId, candidate.id, plan, now)
              // the gate flipped at the planned second regardless; this tells
              // the browsers that were drawn before it did
              if (swept.ratified > 0) {
                yield* announce(candidate.tenantId, candidate.id, [{ kind: 'phase-changed' }])
              }
              return swept.ratified
            }),
          ),
        ).pipe(
          Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
          // One batch at a time, and one batch's trouble is its own. Without
          // this the loop carried the first failure out of the sweep and
          // every candidate after it - ordered by id, so the same ones every
          // tick - simply stopped having their boundaries ratified. A
          // deadline that has passed is not a thing to stay quiet about, so
          // it is logged by name and the sweep goes on.
          Effect.catchCause((cause) =>
            Effect.logError('a batch could not be swept', cause).pipe(
              Effect.annotateLogs({ tenantId: candidate.tenantId, batchId: candidate.id }),
              Effect.as(0),
            ),
          ),
        )
      }
      return { scanned: candidates.length, ratified }
    }).pipe(Effect.withSpan('Assessment.sweepDueBoundaries')),
  }
}
