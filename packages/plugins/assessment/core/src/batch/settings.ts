import { randomUUID } from 'node:crypto'
import { Clock, Effect } from 'effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { BatchNotFound, BatchReadOnly, ReviewReasonInvalid } from '../errors.ts'
import { begunAt } from '../history/db.ts'
import { announce } from '../live/events.ts'
import { listPhaseRows } from '../phase/db.ts'
import { effectiveState } from '../phase/engine/queue.ts'
import { toSnapshots } from '../phase/plan.ts'
import {
  alwaysOffered,
  MAX_REASONS,
  OVERDUE_REASON,
  readReasons,
  REASON_ACTS,
  type ReasonAct,
  reasonWords,
  type ReviewReason,
  type ReviewReasons,
} from '../review/reasons.ts'
import { openRoundCountOfBatch } from '../review/reviewers-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import type { BatchAuthority } from './authority.ts'
import { type SettingsChange, settingsChange } from './changes.ts'
import { lastArchivedAt, lockBatch, oneBatch, updateBatchFields } from './db.ts'
import { recordConfigChange } from './detail.ts'
import { creationOf, reasonUsesOf, roundNotes } from './settings-db.ts'

// The settings of a round as whoever runs it reads and keeps them: how it
// came to be and where it stands, what has to be true before it ends, the
// reasons a reviewer picks from, and what was ever changed.
//
// The reasons are kept one at a time, each act taking effect as it is made,
// rather than saved as two whole lists: two administrators adding a reason
// at the same moment both have it, and nobody can save away a reason a
// reviewer used while their page was open.

/** a reason as the settings list it: with how often it was given, and what may be done to it */
export interface ReasonRow {
  readonly id: string
  readonly kind: 'preset' | 'custom' | 'system'
  readonly label: string
  readonly enabled: boolean
  /** how often a reviewer, or the system, gave it in this round */
  readonly used: number
  /** the open reason is always on offer, and the system's own is never */
  readonly fixed: boolean
}

export interface ReasonRows {
  readonly reject: readonly ReasonRow[]
  readonly escalate: readonly ReasonRow[]
}

export interface BatchSettings {
  readonly created: { readonly at: number; readonly by: string | null }
  /** when its first stage was given a time, and it stopped being a draft */
  readonly scheduledAt: number | null
  /** when its first stage began, or is to begin */
  readonly startsAt: number | null
  readonly endedAt: number | null
  readonly stages: number
  readonly reasons: ReasonRows
  readonly ending: {
    /** the stage a round has to have reached before it can be ended */
    readonly lastStage: {
      readonly name: string
      readonly at: number | null
      readonly entered: boolean
    } | null
    /** the claims still waiting on a decision */
    readonly unsettled: number
  }
}

export interface SettingsChangeRow extends SettingsChange {
  readonly id: string
  readonly at: number
  readonly actorName: string | null
  readonly reason: string | null
}

export type ReasonWriteError = BatchNotFound | BatchReadOnly | ReviewReasonInvalid | AccessDenied

export interface SettingsMethods {
  readonly getBatchSettings: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<BatchSettings, BatchNotFound | AccessDenied>
  readonly listBatchChanges: (
    tenantId: string,
    batchId: string,
    page: { readonly cursor?: string; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<
    { items: readonly SettingsChangeRow[]; nextCursor: string | null },
    BatchNotFound | AccessDenied | BadRequest
  >
  readonly addReviewReason: (
    tenantId: string,
    batchId: string,
    input: { readonly act: ReasonAct; readonly label: string },
    as: Principal,
  ) => Effect.Effect<ReasonRows, ReasonWriteError>
  /** what it is called, or whether it is on offer */
  readonly changeReviewReason: (
    tenantId: string,
    batchId: string,
    reasonId: string,
    input: { readonly label?: string; readonly enabled?: boolean },
    as: Principal,
  ) => Effect.Effect<ReasonRows, ReasonWriteError>
  readonly removeReviewReason: (
    tenantId: string,
    batchId: string,
    reasonId: string,
    as: Principal,
  ) => Effect.Effect<ReasonRows, ReasonWriteError>
}

/** the lists as an administrator reads them, the system's own reason at the end of the first */
export const reasonRowsOf = (
  reasons: ReviewReasons,
  uses: ReadonlyMap<string, number>,
): ReasonRows => {
  const row = (reason: ReviewReason): ReasonRow => ({
    ...reason,
    used: uses.get(reason.id) ?? 0,
    fixed: alwaysOffered(reason.id),
  })
  return {
    reject: [
      ...reasons.reject.map(row),
      {
        ...OVERDUE_REASON,
        kind: 'system',
        enabled: true,
        used: uses.get(OVERDUE_REASON.id) ?? 0,
        fixed: true,
      },
    ],
    escalate: reasons.escalate.map(row),
  }
}

const CHANGES = 'assessment.batch-changes'

export const makeSettingsMethods = (
  { withDb }: ServiceContext,
  { requireBatchAdministration, requireRosterReach }: BatchAuthority,
): SettingsMethods => {
  const refuse = (reason: ReviewReasonInvalid['reason']) => new ReviewReasonInvalid({ reason })

  /**
   * One change to the lists, under the round's lock: a reviewer giving the
   * reason holds the same lock, so "has anybody used it" cannot go out of
   * date between being asked and being acted on.
   */
  const keepReasons = <E>(
    tenantId: string,
    batchId: string,
    as: Principal,
    change: (
      reasons: ReviewReasons,
      uses: ReadonlyMap<string, number>,
    ) => Effect.Effect<ReviewReasons, E>,
  ) =>
    dieQuery(
      withDb(
        transaction(
          Effect.gen(function* () {
            const locked = yield* lockBatch(tenantId, batchId, as)
            if (!locked) return yield* new BatchNotFound()
            yield* requireRosterReach(as, tenantId, batchId)
            if (locked.status === 'archived') return yield* new BatchReadOnly()
            const before = readReasons((yield* oneBatch(tenantId, batchId))!.reviewReasons)
            const uses = yield* reasonUsesOf(tenantId, batchId)
            const after = yield* change(before, uses)
            if (after !== before) {
              yield* updateBatchFields(tenantId, batchId, { reviewReasons: after })
              yield* recordConfigChange(
                tenantId,
                batchId,
                locked.status,
                { reviewReasons: [before, after] },
                as.userId,
                null,
              )
              yield* announce(tenantId, batchId, [{ kind: 'settings-changed' }])
            }
            return reasonRowsOf(after, uses)
          }),
        ),
      ),
    )

  /** words nobody else in the list has, the system's own included */
  const wordsFor = (
    typed: string,
    act: ReasonAct,
    reasons: ReviewReasons,
    except?: string,
  ): Effect.Effect<string, ReviewReasonInvalid> => {
    const label = reasonWords(typed)
    if (label === '') return Effect.fail(refuse('blank'))
    const taken =
      reasons[act].some((one) => one.id !== except && one.label === label) ||
      (act === 'reject' && label === OVERDUE_REASON.label)
    return taken ? Effect.fail(refuse('taken')) : Effect.succeed(label)
  }

  const replaced = (reasons: ReviewReasons, act: ReasonAct, list: readonly ReviewReason[]) => ({
    ...reasons,
    [act]: list,
  })

  const located = (reasons: ReviewReasons, reasonId: string) => {
    for (const act of REASON_ACTS) {
      const reason = reasons[act].find((one) => one.id === reasonId)
      if (reason !== undefined) return Effect.succeed({ act, reason })
    }
    return Effect.fail(refuse('not-found'))
  }

  return {
    getBatchSettings: Effect.fn('Assessment.getBatchSettings')(function* (tenantId, batchId, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      const now = yield* Clock.currentTimeMillis
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const batch = (yield* oneBatch(tenantId, batchId))!
            const created = (yield* creationOf(tenantId, batchId))!
            const plan = toSnapshots(yield* listPhaseRows(tenantId, batchId))
            const last = plan.at(-1)
            const began = (phase: (typeof plan)[number] | undefined) =>
              phase === undefined ? null : (phase.actualEntryAt ?? phase.plannedEntryAt)
            return {
              created,
              scheduledAt: yield* begunAt(tenantId, batchId),
              startsAt: began(plan[0]),
              endedAt:
                batch.status === 'archived' ? yield* lastArchivedAt(tenantId, batchId) : null,
              stages: plan.length,
              reasons: reasonRowsOf(
                readReasons(batch.reviewReasons),
                yield* reasonUsesOf(tenantId, batchId),
              ),
              ending: {
                lastStage:
                  last === undefined
                    ? null
                    : {
                        name: last.displayName,
                        at: began(last),
                        entered: effectiveState(plan, now).index === plan.length - 1,
                      },
                unsettled: yield* openRoundCountOfBatch(tenantId, batchId),
              },
            } satisfies BatchSettings
          }),
        ),
      )
    }),

    listBatchChanges: Effect.fn('Assessment.listBatchChanges')(
      function* (tenantId, batchId, page, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const key = readQueryCursor(page.cursor, CHANGES, ['text'])
        if (key === null || (key !== undefined && !/^\d{1,18}$/.test(key[0]!))) {
          return yield* cursorUnusable()
        }
        const notes = yield* dieQuery(
          withDb(
            roundNotes(tenantId, batchId, {
              ...(key === undefined ? {} : { before: key[0]! }),
              limit: page.limit + 1,
            }),
          ),
        )
        const shown = notes.slice(0, page.limit)
        return {
          // a note that only says something else changed has nothing to show
          // here; the page is shorter by it, and the next one starts after it
          items: shown.flatMap((note): readonly SettingsChangeRow[] => {
            const change = settingsChange(note.before, note.after)
            return change === null
              ? []
              : [
                  {
                    ...change,
                    id: note.id,
                    at: note.at,
                    actorName: note.actorName,
                    reason: note.reason,
                  },
                ]
          }),
          nextCursor:
            notes.length > page.limit ? encodeQueryCursor(CHANGES, [shown.at(-1)!.id]) : null,
        }
      },
    ),

    addReviewReason: Effect.fn('Assessment.addReviewReason')(
      (tenantId, batchId, { act, label: typed }, as) =>
        keepReasons(tenantId, batchId, as, (reasons) =>
          Effect.gen(function* () {
            if (reasons[act].length >= MAX_REASONS) return yield* refuse('too-many')
            const label = yield* wordsFor(typed, act, reasons)
            return replaced(reasons, act, [
              ...reasons[act],
              { id: randomUUID(), kind: 'custom', label, enabled: true },
            ])
          }),
        ),
    ),

    changeReviewReason: Effect.fn('Assessment.changeReviewReason')(
      (tenantId, batchId, reasonId, input, as) =>
        keepReasons(tenantId, batchId, as, (reasons, uses) =>
          Effect.gen(function* () {
            const { act, reason } = yield* located(reasons, reasonId)
            const label =
              input.label === undefined
                ? reason.label
                : yield* wordsFor(input.label, act, reasons, reasonId)
            const enabled = input.enabled ?? reason.enabled
            if (label !== reason.label) {
              if (reason.kind !== 'custom') return yield* refuse('preset')
              if ((uses.get(reasonId) ?? 0) > 0) return yield* refuse('in-use')
            }
            if (!enabled && alwaysOffered(reasonId)) return yield* refuse('always-offered')
            if (label === reason.label && enabled === reason.enabled) return reasons
            return replaced(
              reasons,
              act,
              reasons[act].map((one) => (one.id === reasonId ? { ...one, label, enabled } : one)),
            )
          }),
        ),
    ),

    removeReviewReason: Effect.fn('Assessment.removeReviewReason')(
      (tenantId, batchId, reasonId, as) =>
        keepReasons(tenantId, batchId, as, (reasons, uses) =>
          Effect.gen(function* () {
            const { act, reason } = yield* located(reasons, reasonId)
            if (reason.kind !== 'custom') return yield* refuse('preset')
            if ((uses.get(reasonId) ?? 0) > 0) return yield* refuse('in-use')
            return replaced(
              reasons,
              act,
              reasons[act].filter((one) => one.id !== reasonId),
            )
          }),
        ),
    ),
  }
}
