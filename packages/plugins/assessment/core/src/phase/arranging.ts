import { Clock, Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { MAX_PLAN_PHASES } from '../api/limits.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import { lockBatch, rosterAnchors, updateBatchFields } from '../batch/db.ts'
import { recordConfigChange } from '../batch/detail.ts'
import {
  type ArrangePlanError,
  BatchNoParticipants,
  BatchNotFound,
  BatchReadOnly,
  PlanInvalid,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import type { ServiceContext } from '../server/context.ts'
import {
  deletePhases,
  insertPhase,
  insertPhaseEvent,
  listPhaseRows,
  type PhaseRow,
  seatPhases,
  stepAside,
} from './db.ts'
import { type ArrangedPhase, reviewArrangement } from './engine/arrangement.ts'
import { effectiveState } from './engine/queue.ts'
import {
  arrangementOf,
  freshPhaseKey,
  type PlanPhase,
  planTooLong,
  readPlan,
  toSnapshots,
} from './plan.ts'
import { ratifyPending } from './standing.ts'

// Everything of a round that has not begun, put where it is to stand in one
// act: somebody saw what each phase's times would become, and either all of
// them do or none.

export interface Arrangement {
  /** the phases that have not begun, in the order they are to run; whichever is not named is taken away */
  readonly phases: readonly ArrangedPhase[]
  /** the arrangement they looked at (arrangementOf); another one is refused */
  readonly expected: string
}

export interface ArrangingMethods {
  readonly arrangePhases: (
    tenantId: string,
    batchId: string,
    arrangement: Arrangement,
    as: Principal,
  ) => Effect.Effect<readonly PlanPhase[], ArrangePlanError>
}

/** kept finer than it travels, an instant sent back as it was read is the one that is kept */
const kept = (was: number | null, sent: number | null) =>
  was !== null && sent !== null && Math.trunc(was) === Math.trunc(sent) ? was : sent

/** a phase of the arrangement at the place it is to have in the plan */
const seatsOf = (
  begun: number,
  phases: readonly ArrangedPhase[],
  before: ReadonlyMap<string, PhaseRow>,
) =>
  phases.flatMap((one, index) =>
    'id' in one
      ? [
          {
            id: one.id,
            ordinal: begun + index,
            plannedEntryAt: kept(before.get(one.id)!.plannedEntryAt, one.plannedEntryAt),
          },
        ]
      : [],
  )

export const makeArrangingMethods = (
  { withDb }: Pick<ServiceContext, 'withDb'>,
  { requireRosterReach }: Pick<BatchAuthority, 'requireRosterReach'>,
): ArrangingMethods => ({
  arrangePhases: Effect.fn('Assessment.arrangePhases')(function* (
    tenantId,
    batchId,
    { phases, expected },
    as,
  ) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* lockBatch(tenantId, batchId, as)
          if (!locked) return yield* new BatchNotFound()
          yield* requireRosterReach(as, tenantId, batchId)
          if (locked.status === 'archived') return yield* new BatchReadOnly()
          const now = yield* Clock.currentTimeMillis
          // the clock first, so a boundary that already fired is history
          // rather than something still being arranged
          yield* ratifyPending(
            tenantId,
            batchId,
            toSnapshots(yield* listPhaseRows(tenantId, batchId)),
            now,
          )
          const rows = yield* listPhaseRows(tenantId, batchId)
          if (arrangementOf(rows) !== expected) {
            return yield* new PlanInvalid({
              refusals: [{ reason: 'plan-changed', phaseId: null }],
            })
          }
          const plan = toSnapshots(rows)
          const review = reviewArrangement(plan, now, phases)
          if (review.refusals.length > 0) {
            return yield* new PlanInvalid({ refusals: review.refusals })
          }
          const begun = effectiveState(plan, now).index + 1
          if (begun + phases.length > MAX_PLAN_PHASES) return yield* planTooLong()

          // The first time somebody puts a phase in the diary, the batch
          // stops being a draft. Nothing is created here: the roster and
          // the access baseline were settled when the batch was created,
          // so this only checks that there is somebody to enroll and puts
          // the batch into service.
          const dated = phases.some(({ plannedEntryAt }) => plannedEntryAt !== null)
          if (locked.status === 'draft' && dated) {
            if ((yield* rosterAnchors(tenantId, batchId)).length === 0) {
              return yield* new BatchNoParticipants()
            }
            yield* updateBatchFields(tenantId, batchId, { status: 'active' })
          }

          const before = new Map(rows.map((row) => [row.id, row]))
          const seats = seatsOf(begun, phases, before)
          const named = new Set(seats.map(({ id }) => id))
          const gone = rows.slice(begun).flatMap(({ id }) => (named.has(id) ? [] : [id]))
          yield* deletePhases(tenantId, batchId, gone)
          const moved = seats.filter(({ id, ordinal }) => before.get(id)!.ordinal !== ordinal)
          yield* stepAside(
            tenantId,
            moved.map(({ id }) => id),
          )
          const known: { readonly phaseKey: string }[] = [...rows]
          const added: { readonly id: string; readonly plannedEntryAt: number | null }[] = []
          for (const [index, one] of phases.entries()) {
            if ('id' in one) continue
            const phaseKey = freshPhaseKey(known)
            const id = yield* insertPhase({
              tenantId,
              batchId,
              ordinal: begun + index,
              phaseKey,
              displayName: one.add.displayName.trim(),
              description: one.add.description ?? '',
              entryNote: one.add.entryNote ?? '',
              permissionProfile: one.add.permissionProfile ?? [],
              plannedEntryAt: one.plannedEntryAt,
            })
            known.push({ phaseKey })
            added.push({ id, plannedEntryAt: one.plannedEntryAt })
            yield* insertPhaseEvent({ tenantId, phaseId: id, kind: 'inserted', actorId: as.userId })
          }
          const timed = seats.filter(
            ({ id, plannedEntryAt }) => before.get(id)!.plannedEntryAt !== plannedEntryAt,
          )
          const moves = new Set([...moved, ...timed])
          yield* seatPhases(
            tenantId,
            seats.filter((seat) => moves.has(seat)),
          )
          for (const { id, plannedEntryAt } of [
            ...timed,
            ...added.filter(({ plannedEntryAt }) => plannedEntryAt !== null),
          ]) {
            yield* insertPhaseEvent({
              tenantId,
              phaseId: id,
              kind: plannedEntryAt === null ? 'unscheduled' : 'scheduled',
              plannedAt: plannedEntryAt,
              actorId: as.userId,
            })
          }

          // And withdrawing the last time releases it again. Only a batch
          // that never actually entered a phase can go back: once something
          // has happened, it happened. The roster stays - a draft has one
          // too, and throwing it away would lose whatever the administrator
          // had adjusted on it.
          if (locked.status === 'active' && begun === 0 && !dated) {
            yield* updateBatchFields(tenantId, batchId, { status: 'draft' })
          }
          if (moves.size + added.length + gone.length > 0) {
            yield* recordConfigChange(
              tenantId,
              batchId,
              locked.status,
              {
                phaseArrangement: {
                  timed: timed.map(({ id, plannedEntryAt }) => ({ phaseId: id, plannedEntryAt })),
                  moved: moved.map(({ id }) => id),
                  inserted: added.map(({ id }) => id),
                  removed: gone,
                },
              },
              as.userId,
              null,
            )
            // the timetable moved: screens showing it re-read, and the
            // scheduler re-aims its alarm at whatever is now next. What
            // the round will open changes with a phase more or less.
            yield* announce(tenantId, batchId, [
              { kind: 'plan-changed' },
              ...(added.length + gone.length > 0 ? [{ kind: 'phase-changed' as const }] : []),
            ])
          }
          return yield* readPlan(tenantId, batchId)
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  }),
})
