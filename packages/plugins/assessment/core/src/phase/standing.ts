import { Effect } from 'effect'
import { type BatchRow, lastArchivedAt, setCurrentPhase } from '../batch/db.ts'
import { insertPhaseEvent, listPhaseRows, phaseScopes, setPhaseActual } from './db.ts'
import { effectiveState } from './engine/queue.ts'
import type { EpochMillis, PhasePlan, PhaseSnapshot } from './engine/types.ts'
import { gateAllows, type GateContext, type GateDecision } from './gate.ts'
import { toSnapshots } from './plan.ts'

// Where a round stands in its plan right now, and what that opens.

/**
 * Ratifies clock-crossed boundaries and catches the projection up.
 * Idempotent: the actual lands once, re-running writes nothing.
 */
export const ratifyPending = (
  tenantId: string,
  batchId: string,
  plan: PhasePlan,
  now: EpochMillis,
) =>
  Effect.gen(function* () {
    const state = effectiveState(plan, now)
    let ratified = 0
    for (const pending of state.pending) {
      // the write is conditional on the actual still being null, so a
      // concurrent ratifier converges instead of writing history twice;
      // only the call that won reports the boundary
      const wrote = yield* setPhaseActual(tenantId, pending.phaseId, pending.actualEntryAt)
      if (wrote) {
        ratified++
        yield* insertPhaseEvent({
          tenantId,
          phaseId: pending.phaseId,
          kind: 'entered',
          actualAt: pending.actualEntryAt,
          processedAt: now,
        })
      }
    }
    if (state.pending.length > 0 && state.phase !== null) {
      yield* setCurrentPhase(tenantId, batchId, state.phase.id)
    }
    return { state, ratified }
  })

/** the current phase's profile and scopes, null before any phase is in effect */
/**
 * Whether the stage the plan computes is really the stage in hand.
 *
 * It is not, if the round was closed after that stage began: reopening
 * appends a new one, and until that one arrives the round is between
 * stages rather than back in the last one it ran.
 */
const beganAfter = (phase: PhaseSnapshot, closed: number | null) => {
  if (closed === null) return true
  const began = phase.actualEntryAt ?? phase.plannedEntryAt
  return began !== null && began > closed
}

const inService = (tenantId: string, batchId: string, phase: PhaseSnapshot) =>
  Effect.map(lastArchivedAt(tenantId, batchId), (closed) => beganAfter(phase, closed))

/** the same answer as effectivePhaseIndex, for a page of rounds at once */
export const effectiveIndexOf = (
  status: string,
  plan: PhasePlan,
  now: EpochMillis,
  closed: number | null,
) => {
  if (status !== 'active') return null
  const state = effectiveState(plan, now)
  if (state.phase === null) return null
  return beganAfter(state.phase, closed) ? state.index : null
}

/**
 * Which stage is in hand, or nothing at all.
 *
 * One answer for the gate, the timeline and whatever asks next. A draft has
 * not begun; an archived round is over; a round reopened for a date still
 * to come is between stages until that date arrives - and none of those is
 * "the last stage it ran", which is what a plan read on its own says.
 */
export const effectivePhaseIndex = (
  tenantId: string,
  batch: BatchRow,
  plan: PhasePlan,
  now: EpochMillis,
) =>
  Effect.gen(function* () {
    if (batch.status !== 'active') return null
    const state = effectiveState(plan, now)
    if (state.phase === null) return null
    return (yield* inService(tenantId, batch.id, state.phase)) ? state.index : null
  })

export const gateView = (tenantId: string, batch: BatchRow, now: EpochMillis) =>
  Effect.gen(function* () {
    const plan = toSnapshots(yield* listPhaseRows(tenantId, batch.id))
    const here = yield* effectivePhaseIndex(tenantId, batch, plan, now)
    if (here === null) return null
    const phase = plan[here]!
    const scopes = yield* phaseScopes(tenantId, phase.id)
    return {
      profile: phase.permissionProfile,
      itemScope: scopes.items,
      participantScope: scopes.participants,
    }
  })

export const decide = (
  view: {
    profile: readonly string[]
    itemScope: ReadonlySet<string>
    participantScope: ReadonlySet<string>
  } | null,
  code: string,
  ctx: GateContext | undefined,
): GateDecision =>
  gateAllows({
    code,
    profile: view === null ? null : view.profile,
    itemScope: view === null ? new Set() : view.itemScope,
    participantScope: view === null ? new Set() : view.participantScope,
    ...(ctx !== undefined ? { ctx } : {}),
  })
