import { Clock, Effect, Option, Result } from 'effect'
import { BadRequest, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { explicitAssignments } from '../access/db.ts'
import { acceptAssignments, type AccessReading, batchResource } from '../access/reading.ts'
import { BatchCreated, BatchDeleted } from '../actions.ts'
import { MAX_PLAN_PHASES } from '../api/limits.ts'
import {
  batchConstraints,
  BatchNotFound,
  BatchReadOnly,
  BatchStatusInvalid,
  type CreateBatchError,
  type DeleteBatchError,
  MaterialRangeInvalid,
  PlanInvalid,
  type SetBatchStatusError,
  type UpdateBatchError,
} from '../errors.ts'
import {
  currentBatchConfigs,
  liveBatchPayloads,
  liveBatchRecognitions,
} from '../item/standing-db.ts'
import { revisionsByIdOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import { BATCH_STAFF_CODES } from '../permissions.ts'
import {
  insertPhase,
  insertPhaseEvent,
  listPhaseRows,
  setPhaseActual,
  updatePhaseFields,
} from '../phase/db.ts'
import { reviewInsertion } from '../phase/engine/edits.ts'
import type { EpochMillis } from '../phase/engine/types.ts'
import { freshPhaseKey, planTooLong, toSnapshots } from '../phase/plan.ts'
import { ratifyPending } from '../phase/standing.ts'
import { DEFAULT_REVIEW_REASONS } from '../review/reasons.ts'
import { openRoundCountOfBatch } from '../review/reviewers-db.ts'
import { recordAdmissions } from '../roster/admission.ts'
import { importCandidates } from '../roster/candidates-db.ts'
import { insertParticipants, insertRosterImport } from '../roster/db.ts'
import { participantRowByUser } from '../scoring/db.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { judgeRecognition } from '../scoring/recognition.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import {
  orgTypesNamed,
  scopeOptions as scopeOptionRows,
  userTypeOptions as userTypeOptionRows,
} from '../units/db.ts'
import { validateScopeSelection } from '../units/selection.ts'
import { type BatchAuthority, READ_ALL, REDETERMINE, runsRounds } from './authority.ts'
import type { BatchCards, BatchListRow } from './cards.ts'
import {
  deleteBatchRow,
  actAs,
  insertBatch,
  insertLifecycleEvent,
  insertManagementAnchors,
  knownTimeZone,
  lockBatch,
  lockTenant,
  oneBatch,
  setCurrentPhase,
  updateBatchFields,
} from './db.ts'
import {
  type BatchDetail,
  type MaterialRange,
  parseRange,
  readDetail,
  readReviewReasons,
  recordConfigChange,
} from './detail.ts'
import {
  countBatches,
  countBatchesByStatus,
  listBatchesPage,
  userBatchesPage,
  type UserBatchRow,
  userEntriesPage,
  type UserEntryRow,
} from './listing-db.ts'

// Rounds: making them, changing them, and the lists they stand in.

/**
 * Who the reader is in this round, as navigation reads it (§32.57 sibling
 * ruling): coarse standing, not an act-permission mirror, and deliberately
 * gate-free - "you are a reviewer here" does not flicker with the phases.
 * Computed with the same arithmetic the acts use, never re-derived by a
 * screen.
 */
export interface BatchCapabilities {
  /** a membership row exists - excluded people keep their history (§32.56) */
  readonly personal: boolean
  readonly review: boolean
  readonly record: boolean
  readonly manage: boolean
  /** may re-determine claims here, and so read the accounts it covers (ruling #33) */
  readonly redetermine: boolean
  /** may view every claim handed in over the people it covers, and their accounts (ruling of 2026-09-29) */
  readonly readAll: boolean
}

export interface CreateBatchInput {
  readonly name: string
  readonly descriptionMd?: string
  readonly materialRange: MaterialRange
  readonly timezone?: string
  /**
   * Where the first people come from: a query run once, here, and then only
   * a record of having been run. The batch keeps no scope - who takes part is
   * the roster from this point on.
   */
  readonly import: {
    readonly orgNodeIds: readonly string[]
    readonly userTypeIds: readonly string[]
  }
}

export interface UpdateBatchInput {
  readonly name?: string
  readonly descriptionMd?: string | null
  readonly materialRange?: MaterialRange
  readonly timezone?: string
  readonly reviewReasons?: {
    readonly reject: readonly string[]
    readonly escalate: readonly string[]
  }
  readonly reason?: string
}

export interface ArchiveInput {
  readonly status: 'archived'
  readonly reason?: string
}

/**
 * Opening a finished batch again.
 *
 * Never a rollback: the archive stands as a fact and the phases that ran keep
 * their intervals. What reopening does is continue the plan, so it always
 * brings a new phase with it - the second round of submissions is not the
 * first one happening again.
 */
export interface ReopenInput {
  readonly status: 'active'
  readonly reason: string
  readonly phase: {
    readonly displayName: string
    readonly description?: string
    readonly permissionProfile?: readonly string[]
  }
  /** null enters the new phase now; an instant schedules it */
  readonly plannedEntryAt: EpochMillis | null
}

export interface BatchMethods {
  readonly createBatch: (
    tenantId: string,
    input: CreateBatchInput,
    as: Principal,
  ) => Effect.Effect<BatchDetail, CreateBatchError>
  /** whether this person holds the batch permission anywhere at all */
  readonly canCreateBatch: (as: Principal) => Effect.Effect<boolean>
  readonly countBatchesByStatus: (
    tenantId: string,
    filter: { q?: string },
    as: Principal,
  ) => Effect.Effect<{ draft: number; active: number; archived: number }>
  readonly listBatches: (
    tenantId: string,
    filter: {
      status?: 'draft' | 'active' | 'archived'
      q?: string
      after?: { createdAt: string; id: string }
      limit: number
      offset?: number
    },
    as: Principal,
  ) => Effect.Effect<readonly BatchListRow[]>
  readonly countBatches: (
    tenantId: string,
    filter: { status?: 'draft' | 'active' | 'archived'; q?: string },
    as: Principal,
  ) => Effect.Effect<number>
  readonly pageBatches: (
    tenantId: string,
    filter: { status?: 'draft' | 'active' | 'archived'; q?: string; page: number; limit: number },
    as: Principal,
  ) => Effect.Effect<{
    items: readonly BatchListRow[]
    total: number
    page: number
    pageSize: number
    statusCounts: { draft: number; active: number; archived: number }
  }>
  /** the rounds one person is or was in, among those the reader may see */
  readonly listUserBatches: (
    tenantId: string,
    userId: string,
    filter: { page?: number; limit: number },
    as: Principal,
  ) => Effect.Effect<{
    items: readonly UserBatchRow[]
    total: number
    page: number
    pageSize: number
  }>
  /** what one person filed, in the rounds the reader administers or works on */
  readonly listUserEntries: (
    tenantId: string,
    userId: string,
    filter: { page?: number; limit: number },
    as: Principal,
  ) => Effect.Effect<{
    items: readonly UserEntryRow[]
    total: number
    page: number
    pageSize: number
  }>
  readonly getBatch: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<BatchDetail & { capabilities: BatchCapabilities }, BatchNotFound>
  /**
   * Who this reader is in the round. `manageable` is the batch row's own
   * projection when the caller has read it; undefined, it is asked here,
   * with the same predicate.
   */
  readonly capabilitiesFor: (
    tenantId: string,
    batchId: string,
    manageable: boolean | undefined,
    as: Principal,
  ) => Effect.Effect<BatchCapabilities>
  /** refuses a batch this person neither administers nor takes part in */
  readonly assertVisible: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied>
  readonly updateBatch: (
    tenantId: string,
    batchId: string,
    input: UpdateBatchInput,
    as: Principal,
  ) => Effect.Effect<BatchDetail, UpdateBatchError>
  /**
   * Archiving a batch that has reached its last phase, and reopening one
   * that was archived. Starting is not here: a batch starts by having its
   * first phase scheduled, which is the same act as promising it will run.
   */
  readonly setBatchStatus: (
    tenantId: string,
    batchId: string,
    input: ArchiveInput | ReopenInput,
    as: Principal,
  ) => Effect.Effect<BatchDetail, SetBatchStatusError>
  /** a draft that never ran, removed with everything configured on it */
  readonly deleteBatch: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, DeleteBatchError>
  /** the units a batch may face, and their kinds named, for a picker that narrows by kind */
  readonly scopeOptions: (
    tenantId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      nodes: readonly {
        id: string
        name: string
        parentId: string | null
        depth: number
        orgTypeId: string
        sortOrder: number
      }[]
      orgTypes: readonly { id: string; name: string }[]
    },
    AccessDenied
  >
  readonly userTypeOptions: (
    tenantId: string,
    as: Principal,
  ) => Effect.Effect<readonly { id: string; code: string; name: string }[], AccessDenied>
}

export const makeBatchMethods = (
  { withDb, rbac, audit, itemTypes }: ServiceContext,
  { bringable, batchAuthority }: AccessReading,
  {
    viewerOf,
    requireBatchVisible,
    requireBatchSeen,
    requireRosterReach,
    roundsHeld,
  }: BatchAuthority,
  { batchesWithStanding }: BatchCards,
): BatchMethods => {
  /** this batch, as an object authority can be confined to */
  /** a zone the database reads the way its name says, or a refusal before it is stored */
  const requireKnownZone = (zone: string) =>
    Effect.flatMap(knownTimeZone(zone), (known) =>
      known
        ? Effect.void
        : Effect.fail(new BadRequest({ message: 'not a time zone the database knows' })),
    )

  return {
    createBatch: Effect.fn('Assessment.createBatch')(function* (tenantId, input, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            // the units are read, and anchored to, behind whoever is binning
            // one of them: asked before the lock, a unit binned in between
            // would be written down as where the round is run from
            yield* lockTenant(tenantId)
            const nodes = yield* validateScopeSelection(tenantId, input.import.orgNodeIds)
            for (const node of nodes) yield* rbac.requireAt(as, BATCH_MANAGE, node.id)
            if (input.timezone !== undefined) yield* requireKnownZone(input.timezone)
            yield* actAs(as)
            const created = yield* insertBatch({
              tenantId,
              name: input.name,
              descriptionMd: input.descriptionMd ?? null,
              materialStart: input.materialRange.start,
              materialEnd: input.materialRange.end,
              // the system's defaults, copied in and owned by the batch from
              // here on: editing them later is this batch's business alone
              reviewReasons: DEFAULT_REVIEW_REASONS,
              ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
            })
            const batchId = created.id
            yield* audit.record(BatchCreated, {
              tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: batchId, label: input.name },
              details: { scopeNodeCount: nodes.length },
            })
            // The one place these units are used, and the last: they are the
            // query that fills the batch's two populations, not a definition
            // it will have to be kept in step with afterwards. Who takes part
            // is the roster from here on; who may work on it is what was
            // accepted here, and both are changed by somebody deciding to.
            const nodeIds = nodes.map((node) => node.id)
            const userTypeIds = [...new Set(input.import.userTypeIds)]
            // where this round is run from, kept for as long as it exists:
            // the roster is what it has become, and a roster can empty
            yield* insertManagementAnchors(tenantId, batchId, nodeIds)
            const admitted = yield* insertParticipants(
              tenantId,
              batchId,
              yield* importCandidates(
                tenantId,
                batchId,
                nodeIds,
                userTypeIds,
                yield* rbac.listAuthorizedScope(as, BATCH_MANAGE),
              ),
              as.userId,
            )
            yield* recordAdmissions(tenantId, batchId, admitted, as.userId)
            yield* insertRosterImport({
              tenantId,
              batchId,
              orgNodeIds: nodeIds,
              userTypeIds,
              importedCount: admitted.length,
              actorId: as.userId,
            })
            yield* acceptAssignments(
              tenantId,
              batchId,
              yield* bringable(
                tenantId,
                yield* rbac.listApplicableAssignments({
                  tenantId,
                  codes: [...BATCH_STAFF_CODES],
                  nodeIds,
                }),
              ),
              'inherited',
              as.userId,
            )
            const batch = yield* oneBatch(tenantId, batchId)
            return { ...(yield* readDetail(tenantId, batch!)), manageable: true }
          }),
        ),
      ).pipe(
        translateConstraints(batchConstraints),
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
    }),

    canCreateBatch: Effect.fn('Assessment.canCreateBatch')(function* (as) {
      // creating validates every unit the form chose; this only says whether
      // there is any unit at all it could choose from
      return runsRounds(yield* rbac.listAuthorizedScope(as, BATCH_MANAGE))
    }),

    countBatchesByStatus: Effect.fn('Assessment.countBatchesByStatus')(function* (
      tenantId: string,
      filter: { q?: string },
      as: Principal,
    ) {
      return yield* dieQuery(withDb(countBatchesByStatus(tenantId, yield* viewerOf(as), filter)))
    }),

    listBatches: Effect.fn('Assessment.listBatches')(function* (tenantId, filter, as) {
      const viewer = yield* viewerOf(as)
      const rows = yield* dieQuery(withDb(listBatchesPage(tenantId, viewer, filter)))
      return yield* batchesWithStanding(tenantId, rows)
    }),

    countBatches: Effect.fn('Assessment.countBatches')(function* (tenantId, filter, as) {
      return yield* dieQuery(withDb(countBatches(tenantId, yield* viewerOf(as), filter)))
    }),

    pageBatches: Effect.fn('Assessment.pageBatches')(function* (tenantId, filter, as) {
      const viewer = yield* viewerOf(as)
      return yield* dieQuery(
        withDb(
          transaction(
            Effect.gen(function* () {
              const total = yield* countBatches(tenantId, viewer, filter)
              const window = pageWindow(filter.page, filter.limit, total)
              const rows = yield* listBatchesPage(tenantId, viewer, {
                ...filter,
                offset: window.offset,
              })
              const statusCounts = yield* countBatchesByStatus(
                tenantId,
                viewer,
                filter.q === undefined ? {} : { q: filter.q },
              )
              return {
                items: yield* batchesWithStanding(tenantId, rows),
                total,
                page: window.page,
                pageSize: filter.limit,
                statusCounts,
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    }),

    listUserBatches: Effect.fn('Assessment.listUserBatches')(
      function* (tenantId, userId, filter, as) {
        const viewer = yield* viewerOf(as)
        return yield* dieQuery(withDb(userBatchesPage(tenantId, userId, viewer, filter)))
      },
    ),

    listUserEntries: Effect.fn('Assessment.listUserEntries')(
      function* (tenantId, userId, filter, as) {
        const viewer = yield* viewerOf(as)
        return yield* dieQuery(withDb(userEntriesPage(tenantId, userId, viewer, filter)))
      },
    ),

    getBatch: Effect.fn('Assessment.getBatch')(function* (tenantId, batchId, as) {
      // with the reader, so the row can say whether it is theirs to change:
      // asked without one it answered "no" to everybody, and every control
      // that reads it quietly disappeared
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId, yield* viewerOf(as))))
      if (!batch) return yield* new BatchNotFound()
      yield* requireBatchSeen(tenantId, batchId, as)
      const detail = yield* dieQuery(withDb(readDetail(tenantId, batch)))
      const membership = yield* dieQuery(withDb(participantRowByUser(tenantId, batchId, as.userId)))
      const authority = yield* batchAuthority(tenantId, batchId, as.userId)
      return {
        ...detail,
        capabilities: {
          personal: membership !== null,
          review: authority.has('assessment.review.process'),
          record: authority.has('assessment.entry.record'),
          manage: detail.manageable,
          redetermine: authority.has(REDETERMINE),
          readAll: authority.has(READ_ALL),
        } satisfies BatchCapabilities,
      }
    }),

    /** who this reader is in the round, with the same arithmetic the acts use */
    capabilitiesFor: Effect.fn('Assessment.capabilitiesFor')(function* (
      tenantId: string,
      batchId: string,
      manageable: boolean | undefined,
      as: Principal,
    ) {
      const membership = yield* dieQuery(withDb(participantRowByUser(tenantId, batchId, as.userId)))
      const authority = yield* batchAuthority(tenantId, batchId, as.userId)
      const manage =
        manageable ??
        Result.isSuccess(yield* Effect.result(requireRosterReach(as, tenantId, batchId)))
      return {
        personal: membership !== null,
        review: authority.has('assessment.review.process'),
        record: authority.has('assessment.entry.record'),
        manage,
        redetermine: authority.has(REDETERMINE),
        readAll: authority.has(READ_ALL),
      } satisfies BatchCapabilities
    }),

    assertVisible: requireBatchVisible,

    updateBatch: Effect.fn('Assessment.updateBatch')(function* (tenantId, batchId, input, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* requireRosterReach(as, tenantId, batchId)
            if (locked.status === 'archived') return yield* new BatchReadOnly()

            const before = (yield* oneBatch(tenantId, batchId))!

            const diff: Record<string, unknown> = {}
            if (input.name !== undefined && input.name !== before.name) {
              diff.name = [before.name, input.name]
            }
            if (input.descriptionMd !== undefined && input.descriptionMd !== before.descriptionMd) {
              diff.descriptionMd = [before.descriptionMd, input.descriptionMd]
            }
            if (input.timezone !== undefined && input.timezone !== before.timezone) {
              yield* requireKnownZone(input.timezone)
              diff.timezone = [before.timezone, input.timezone]
            }
            // the lists are offer, not history: events copied the label they
            // used, so editing these never rewrites anything already said
            // the service holds the same line as the wire: labels are
            // stored canonical (trimmed, non-blank, deduplicated AFTER
            // trimming), because a decision's reason arrives trimmed and is
            // matched by inclusion - a padded or blank stored label is an
            // action nobody could ever complete
            const canonicalReasons = (list: readonly string[]) => [
              ...new Set(list.map((label) => label.trim()).filter((label) => label !== '')),
            ]
            const reasonLists =
              input.reviewReasons === undefined
                ? undefined
                : {
                    reject: canonicalReasons(input.reviewReasons.reject),
                    escalate: canonicalReasons(input.reviewReasons.escalate),
                  }
            if (reasonLists !== undefined) {
              const current = readReviewReasons(before.reviewReasons)
              if (
                JSON.stringify(current) !==
                JSON.stringify({ reject: reasonLists.reject, escalate: reasonLists.escalate })
              ) {
                diff.reviewReasons = [current, reasonLists]
              }
            }
            if (input.materialRange !== undefined) {
              const current = parseRange(before.materialRange)
              if (
                current.start !== input.materialRange.start ||
                current.end !== input.materialRange.end
              ) {
                diff.materialRange = [current, input.materialRange]
                // The window is part of what makes the round's questions and
                // their evidence legal, so both are re-read under the
                // candidate range: every active item's current form (a date
                // field can end up with no legal day at all), and every live
                // entry by its own item revision's form. Whatever cannot
                // live inside the new window is named; a driver that is not
                // installed proves nothing and refuses rather than skips.
                const badItems: { itemId: string; reason: string }[] = []
                const configs = yield* currentBatchConfigs(tenantId, batchId)
                for (const row of configs) {
                  const driver = itemTypes.get(row.itemType)
                  if (driver === undefined) {
                    badItems.push({ itemId: row.itemId, reason: 'item-type-not-installed' })
                    continue
                  }
                  for (const issue of driver.configIssues?.(row.formConfig, {
                    materialRange: input.materialRange,
                  }) ?? []) {
                    badItems.push({ itemId: row.itemId, reason: issue.reason })
                  }
                }
                const live = yield* liveBatchPayloads(tenantId, batchId)
                const stranded: { entryId: string; itemId: string }[] = []
                for (const row of live) {
                  const driver = itemTypes.get(row.itemType)
                  if (driver === undefined) {
                    badItems.push({ itemId: row.itemId, reason: 'item-type-not-installed' })
                    continue
                  }
                  const decoded = yield* Effect.result(
                    driver.decodePayload(row.formConfig, row.payload, {
                      materialRange: input.materialRange,
                    }),
                  )
                  if (Result.isFailure(decoded)) {
                    stranded.push({ entryId: row.entryId, itemId: row.itemId })
                  }
                }
                // What a claim stands determined as is held to the window
                // too, wherever its question says a determined day must fall
                // inside it: read against the plan of the version that
                // determined it, as every door that writes one judges it.
                const determined = yield* liveBatchRecognitions(tenantId, batchId)
                const determinedUnder = yield* revisionsByIdOf(tenantId, [
                  ...new Set(determined.map((row) => row.itemRevisionId)),
                ])
                const plans = new Map<string, Option.Option<ScoringPlan>>()
                for (const row of determined) {
                  if (stranded.some((one) => one.entryId === row.entryId)) continue
                  let plan = plans.get(row.itemRevisionId)
                  if (plan === undefined) {
                    const revision = determinedUnder.get(row.itemRevisionId)
                    plan =
                      revision === undefined
                        ? Option.none()
                        : yield* Effect.option(readScoringPlan(revision))
                    plans.set(row.itemRevisionId, plan)
                  }
                  if (Option.isNone(plan)) continue
                  const outside = judgeRecognition(
                    plan.value.recognitionSchemas,
                    row.values,
                    input.materialRange,
                  ).some((issue) => issue.reason === 'out-of-material-range')
                  if (outside) stranded.push({ entryId: row.entryId, itemId: row.itemId })
                }
                if (stranded.length > 0 || badItems.length > 0) {
                  return yield* new MaterialRangeInvalid({ entries: stranded, items: badItems })
                }
              }
            }

            yield* updateBatchFields(tenantId, batchId, {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.descriptionMd !== undefined ? { descriptionMd: input.descriptionMd } : {}),
              ...(input.materialRange !== undefined
                ? {
                    materialStart: input.materialRange.start,
                    materialEnd: input.materialRange.end,
                  }
                : {}),
              ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
              ...(reasonLists !== undefined ? { reviewReasons: reasonLists } : {}),
            })

            yield* recordConfigChange(
              tenantId,
              batchId,
              locked.status,
              diff,
              as.userId,
              input.reason ?? null,
            )

            const batch = yield* oneBatch(tenantId, batchId)
            return { ...(yield* readDetail(tenantId, batch!)), manageable: true }
          }),
        ),
      ).pipe(
        translateConstraints(batchConstraints),
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
    }),

    setBatchStatus: Effect.fn('Assessment.setBatchStatus')(
      function* (tenantId, batchId, input, as) {
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const locked = yield* lockBatch(tenantId, batchId, as)
              if (!locked) return yield* new BatchNotFound()
              yield* requireRosterReach(as, tenantId, batchId)
              const from = locked.status
              const to = input.status
              const now = yield* Clock.currentTimeMillis

              if (input.status === 'archived') {
                if (from !== 'active') {
                  return yield* new BatchStatusInvalid({ from, to, refusal: 'wrong-status' })
                }
                const plan = toSnapshots(yield* listPhaseRows(tenantId, batchId))
                // The end of the plan is the end of the batch: the last phase
                // has no successor to bound it, so archiving is what closes its
                // interval. Reaching it means having entered it - a time in the
                // diary is not the same as having got there.
                const { state } = yield* ratifyPending(tenantId, batchId, plan, now)
                if (state.index !== plan.length - 1) {
                  return yield* new BatchStatusInvalid({
                    from,
                    to,
                    refusal: 'last-phase-not-entered',
                  })
                }
                const openRounds = yield* openRoundCountOfBatch(tenantId, batchId)
                if (openRounds > 0) {
                  return yield* new BatchStatusInvalid({
                    from,
                    to,
                    refusal: 'rounds-open',
                    openRounds,
                  })
                }
                yield* updateBatchFields(tenantId, batchId, { status: 'archived' })
                // nothing is in effect once a round is over, and a projection
                // left behind is what a later reopening would revive
                yield* setCurrentPhase(tenantId, batchId, null)
                yield* insertLifecycleEvent({
                  tenantId,
                  batchId,
                  kind: 'archived',
                  occurredAt: now,
                  actorId: as.userId,
                  reason: input.reason ?? null,
                })
              } else {
                if (from !== 'archived') {
                  return yield* new BatchStatusInvalid({ from, to, refusal: 'wrong-status' })
                }
                if (input.reason.trim() === '') {
                  return yield* new BatchStatusInvalid({ from, to, refusal: 'reason-required' })
                }
                if (input.phase.displayName.trim() === '') {
                  return yield* new BatchStatusInvalid({ from, to, refusal: 'phase-required' })
                }
                const rows = yield* listPhaseRows(tenantId, batchId)
                if (rows.length >= MAX_PLAN_PHASES) return yield* planTooLong()
                // the same rules any other phase is held to: only codes the
                // gate knows, and a time that is still ahead of the round
                const review = reviewInsertion(toSnapshots(rows), now, rows.length, {
                  phaseKey: freshPhaseKey(rows),
                  displayName: input.phase.displayName.trim(),
                  description: input.phase.description?.trim() ?? '',
                  permissionProfile: input.phase.permissionProfile ?? [],
                })
                if (review.refusals.length > 0) {
                  return yield* new PlanInvalid({ refusals: review.refusals })
                }
                if (input.plannedEntryAt !== null && input.plannedEntryAt <= now) {
                  // the word the rest of the plan already uses for this, and
                  // the only one the screen has a sentence for: a second
                  // spelling of the same refusal reached the reader as the
                  // machine key itself
                  return yield* new PlanInvalid({
                    refusals: [{ reason: 'planned-not-in-future', phaseId: null }],
                  })
                }
                const phaseId = yield* insertPhase({
                  tenantId,
                  batchId,
                  ordinal: rows.length,
                  phaseKey: freshPhaseKey(rows),
                  displayName: input.phase.displayName.trim(),
                  description: input.phase.description?.trim() ?? '',
                  // a phase opened to continue an archived round begins now:
                  // there is nothing it is waiting for
                  entryNote: '',
                  permissionProfile: input.phase.permissionProfile ?? [],
                })
                yield* updateBatchFields(tenantId, batchId, { status: 'active' })
                yield* insertLifecycleEvent({
                  tenantId,
                  batchId,
                  kind: 'reopened',
                  occurredAt: now,
                  actorId: as.userId,
                  reason: input.reason.trim(),
                })
                if (input.plannedEntryAt === null) {
                  // reopening now: the new phase starts where the archive ended
                  yield* setPhaseActual(tenantId, phaseId, now)
                  yield* insertPhaseEvent({
                    tenantId,
                    phaseId,
                    kind: 'entered',
                    actualAt: now,
                    processedAt: now,
                    actorId: as.userId,
                    reason: input.reason.trim(),
                  })
                  yield* setCurrentPhase(tenantId, batchId, phaseId)
                } else {
                  yield* updatePhaseFields(tenantId, phaseId, {
                    plannedEntryAt: input.plannedEntryAt,
                  })
                  yield* insertPhaseEvent({
                    tenantId,
                    phaseId,
                    kind: 'scheduled',
                    plannedAt: input.plannedEntryAt,
                    actorId: as.userId,
                  })
                }
              }

              // Archiving closes every door in the round and reopening opens
              // a new one; either way every screen already open is offering
              // acts the round no longer permits. It was the one
              // phase-affecting write here that said nothing.
              // Archiving closes every door in the round and reopening opens
              // a new one; either way every screen already open is offering
              // acts the round no longer permits. It was the one
              // phase-affecting write here that said nothing.
              // Archiving closes every door in the round and reopening opens
              // a new one; either way every screen already open is offering
              // acts the round no longer permits. It was the one
              // phase-affecting write here that said nothing.
              yield* announce(tenantId, batchId, [
                { kind: 'phase-changed' },
                { kind: 'plan-changed' },
                { kind: 'entries-changed' },
                { kind: 'review-inbox-changed' },
                { kind: 'result-changed' },
              ])
              const batch = yield* oneBatch(tenantId, batchId)
              return { ...(yield* readDetail(tenantId, batch!)), manageable: true }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    deleteBatch: Effect.fn('Assessment.deleteBatch')(function* (tenantId, batchId, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* requireRosterReach(as, tenantId, batchId)
            const from = locked.status
            // Only a draft, which is exactly the batch that never ran: the
            // first schedule takes it out of draft, and withdrawing that
            // schedule is how somebody gets back here. Everything on it is
            // configuration - names, descriptions, permissions, a template
            // somebody applied - and none of it is anybody's history.
            if (from !== 'draft') {
              return yield* new BatchStatusInvalid({
                from,
                to: 'deleted',
                refusal: 'already-started',
              })
            }
            const entered = (yield* listPhaseRows(tenantId, batchId)).some(
              (row) => row.actualEntryAt !== null,
            )
            if (entered) {
              return yield* new BatchStatusInvalid({
                from,
                to: 'deleted',
                refusal: 'already-started',
              })
            }
            // The appointments this batch made go with it. Their records
            // are removed with the batch, and a grant bound to a batch that
            // no longer exists could not be revoked by anybody afterwards,
            // while it kept its holder from changing type. Closing them is
            // the batch's own housekeeping, so it asks no appointment
            // authority of whoever deletes the draft. The withdrawn grants
            // stay as history, and their role can then only be disabled.
            for (const assignmentId of yield* explicitAssignments(tenantId, batchId, 'all')) {
              yield* rbac.revokeAssignment({
                tenantId,
                assignmentId,
                resource: batchResource(batchId),
                actor: as,
                authority: 'record-closing',
              })
            }
            yield* deleteBatchRow(tenantId, batchId)
            yield* audit.record(BatchDeleted, {
              tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: batchId },
              details: {},
            })
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    scopeOptions: Effect.fn('Assessment.scopeOptions')(function* (tenantId, as) {
      // no separate permission: what a batch may face is what this caller may
      // manage, so the authorization scope IS the option list
      const held = yield* roundsHeld(as)
      // the whole authorized projection, uncapped. A ceiling here protected
      // nothing - org serves the same rows of the same table to the same
      // tenant with more columns and no ceiling - while costing an
      // administrator at a school of more than five hundred units the ability
      // to name their own unit: path order is pre-order, so a cut leaves a
      // coherent tree that is simply missing everything after the cut, and
      // nothing on the screen says so.
      const nodes = yield* dieQuery(withDb(scopeOptionRows(tenantId, held)))
      const orgTypes = yield* dieQuery(
        withDb(orgTypesNamed(tenantId, [...new Set(nodes.map((node) => node.orgTypeId))])),
      )
      return { nodes, orgTypes }
    }),

    userTypeOptions: Effect.fn('Assessment.userTypeOptions')(function* (tenantId, as) {
      yield* roundsHeld(as)
      return yield* dieQuery(withDb(userTypeOptionRows(tenantId)))
    }),
  }
}
