import type { EditRefusal, EditReview, EditWarning, NewPhaseSpec } from './edits.ts'
import { profileReview } from './edits.ts'
import { effectiveState } from './queue.ts'
import type { EpochMillis, PhasePlan } from './types.ts'

// What has not begun may be arranged at will (§32.123): put in another order,
// moved in time, taken away, or given company. However it was arrived at - one
// time moved, five of them put off together, a phase slipped in between two
// others - it is judged and written as one thing: everything that has not
// begun, in the order it is to run, each with its time or without one.
//
// What holds of every plan holds of the outcome: what has begun stays as it
// is, times go forward, and once a phase has none, the ones behind it have
// none either.

/** a phase that has not begun, at its place among the others */
export type ArrangedPhase = {
  /** the instant it is to begin, or null while nobody can say */
  readonly plannedEntryAt: EpochMillis | null
} & (
  | { readonly id: string }
  /** one there was not, added here */
  | { readonly add: Omit<NewPhaseSpec, 'phaseKey'> }
)

/** whether everything that has not begun may stand like this */
export function reviewArrangement(
  plan: PhasePlan,
  now: EpochMillis,
  next: readonly ArrangedPhase[],
): EditReview {
  const refusals: EditRefusal[] = []
  const warnings: EditWarning[] = []
  const known = new Map(plan.map((phase, index) => [phase.id, index]))
  const state = effectiveState(plan, now)
  const named = new Set<string>()
  let before: { readonly id: string | null; readonly at: EpochMillis } | null =
    state.phase === null
      ? null
      : {
          id: state.phase.id,
          at: state.phase.actualEntryAt ?? state.phase.plannedEntryAt ?? now,
        }
  let undated = false
  for (const [index, one] of next.entries()) {
    const phaseId = 'id' in one ? one.id : null
    if (phaseId === null) {
      const { add } = one as Extract<ArrangedPhase, { add: unknown }>
      if (add.displayName.trim() === '') {
        refusals.push({ reason: 'display-name-blank', phaseId, index })
      }
      const profile = profileReview(phaseId, add.permissionProfile ?? [])
      refusals.push(...profile.refusals.map((refusal) => ({ ...refusal, index })))
      warnings.push(...profile.warnings.map((warning) => ({ ...warning, index })))
    } else {
      const at = known.get(phaseId)
      if (at === undefined) refusals.push({ reason: 'phase-not-found', phaseId, index })
      else if (at <= state.index) refusals.push({ reason: 'phase-already-entered', phaseId, index })
      if (named.has(phaseId)) refusals.push({ reason: 'phase-duplicated', phaseId, index })
      named.add(phaseId)
    }
    const at = one.plannedEntryAt
    if (at === null) {
      undated = true
      continue
    }
    if (undated) refusals.push({ reason: 'schedule-out-of-order', phaseId, index })
    if (at <= now) refusals.push({ reason: 'planned-not-in-future', phaseId, index })
    if (before !== null && at <= before.at) {
      refusals.push({
        reason: 'planned-out-of-order',
        phaseId,
        index,
        ...(before.id === null ? {} : { blockingPhaseId: before.id }),
      })
    }
    before = { id: phaseId, at }
  }
  return refusals.length > 0 ? { refusals, warnings: [] } : { refusals, warnings }
}
