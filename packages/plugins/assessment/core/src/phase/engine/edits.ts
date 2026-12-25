import { PHASE_GATED } from '../../permission-codes.ts'
import { effectiveState, scheduledIndex } from './queue.ts'
import type { EpochMillis, PhasePlan, PhaseSnapshot } from './types.ts'

// The plan editing rules, as structured verdicts rather than booleans: the
// service refuses with these reasons and the ui explains them, so the enum is
// defined once here and consumed everywhere.
//
// The whole rule set rests on one shape, which §32.41 fixes: a plan is an
// entered prefix, then a scheduled prefix, then an unscheduled suffix. What a
// phase is - its name, what it opens, to whom - is edited here, and so is the
// suffix, where nothing has been promised. Times, and the order of whatever
// carries one, are arranged (arrangement.ts).
//
// "Entered" is decided by the clock (effectiveState), not by materialization:
// a boundary the scheduler has not ratified yet is still history, and history
// is not editable.

export type EditRefusalReason =
  | 'phase-not-found'
  /** one phase, named twice in the same write */
  | 'phase-duplicated'
  | 'phase-already-entered'
  | 'ended-phase-name-only'
  | 'display-name-blank'
  | 'planned-not-in-future'
  | 'planned-out-of-order'
  | 'profile-code-not-gated'
  /** a phase may only be scheduled when every phase before it already is */
  | 'schedule-out-of-order'
  /** what carries a time is arranged, never edited around */
  | 'scheduled-phase-immutable'
  | 'insert-not-after-current'

export interface EditRefusal {
  readonly reason: EditRefusalReason
  readonly phaseId: string | null
  /** the phase whose state blocks the edit, when it is not the edited one */
  readonly blockingPhaseId?: string
  /** the offending permission code, for profile refusals */
  readonly code?: string
  /** position in a submitted spec list, for whole-plan reviews */
  readonly index?: number
}

export type EditWarningReason = 'proxy-without-submit'

export interface EditWarning {
  readonly reason: EditWarningReason
  readonly phaseId: string | null
  /** position in a submitted spec list, for whole-plan reviews */
  readonly index?: number
}

export interface EditReview {
  readonly refusals: readonly EditRefusal[]
  readonly warnings: readonly EditWarning[]
}

export type PlanEdit =
  | { readonly kind: 'rename'; readonly phaseId: string; readonly displayName: string }
  | { readonly kind: 'describe'; readonly phaseId: string; readonly description: string }
  | { readonly kind: 'note-entry'; readonly phaseId: string; readonly entryNote: string }
  | {
      readonly kind: 'set-profile'
      readonly phaseId: string
      readonly permissionProfile: readonly string[]
    }

/** what a plan insertion states; it is born unscheduled and unentered */
export interface NewPhaseSpec {
  readonly phaseKey: string
  readonly displayName: string
  readonly description?: string
  readonly entryNote?: string
  readonly permissionProfile?: readonly string[]
}

const ok = (warnings: readonly EditWarning[] = []): EditReview => ({ refusals: [], warnings })
const refuse = (refusals: readonly EditRefusal[]): EditReview => ({ refusals, warnings: [] })

/** the codes a phase may open: the gate's own registry, nothing else */
export function profileReview(phaseId: string | null, profile: readonly string[]): EditReview {
  const refusals: EditRefusal[] = []
  for (const code of profile) {
    if (!PHASE_GATED.has(code)) {
      refusals.push({ reason: 'profile-code-not-gated', phaseId, code })
    }
  }
  const warnings: EditWarning[] = []
  // recording on a student's behalf without letting anything be submitted is
  // a profile that opens a door into a room with no exit
  if (profile.includes('assessment.entry.proxy') && !profile.includes('assessment.entry.submit')) {
    warnings.push({ reason: 'proxy-without-submit', phaseId })
  }
  return { refusals, warnings }
}

/** one edit against the plan it would change */
export function reviewPlanEdit(plan: PhasePlan, now: EpochMillis, edit: PlanEdit): EditReview {
  const index = plan.findIndex((phase) => phase.id === edit.phaseId)
  const phase = plan[index]
  if (phase === undefined) return refuse([{ reason: 'phase-not-found', phaseId: edit.phaseId }])
  const ended = index < effectiveState(plan, now).index

  switch (edit.kind) {
    case 'rename':
      return edit.displayName.trim() === ''
        ? refuse([{ reason: 'display-name-blank', phaseId: phase.id }])
        : ok()
    case 'describe':
      // a description is prose about a phase, editable for as long as the
      // phase is worth describing
      return ok()
    case 'note-entry':
      // and so is what the phase is waiting for; it stops being shown once a
      // time is set, which is a question for whoever reads it, not for this
      return ok()
    case 'set-profile': {
      if (ended) return refuse([{ reason: 'ended-phase-name-only', phaseId: phase.id }])
      return profileReview(phase.id, edit.permissionProfile)
    }
  }
}

/**
 * Where a new phase may land: in the unscheduled suffix, which is the only
 * part of a plan that has promised nothing yet. A phase that already carries
 * a time has been announced, and announcements do not get reordered.
 */
export function reviewInsertion(
  plan: PhasePlan,
  now: EpochMillis,
  position: number,
  spec: NewPhaseSpec,
): EditReview {
  const refusals: EditRefusal[] = []
  if (position <= effectiveState(plan, now).index) {
    refusals.push({ reason: 'insert-not-after-current', phaseId: null })
  }
  if (position <= scheduledIndex(plan)) {
    refusals.push({ reason: 'scheduled-phase-immutable', phaseId: null })
  }
  if (spec.displayName.trim() === '') {
    refusals.push({ reason: 'display-name-blank', phaseId: null })
  }
  if (refusals.length > 0) return refuse(refusals)
  return profileReview(null, spec.permissionProfile ?? [])
}

/**
 * A whole plan of specs, reviewed at once - what a draft rewrite or a
 * template append submits. Times are not part of a spec list: a plan arrives
 * as structure, and every instant on it is committed afterwards, one phase at
 * a time.
 */
export function reviewPlan(specs: readonly NewPhaseSpec[]): EditReview {
  const refusals: EditRefusal[] = []
  const warnings: EditWarning[] = []
  specs.forEach((spec, index) => {
    if (spec.displayName.trim() === '') {
      refusals.push({ reason: 'display-name-blank', phaseId: null, index })
    }
    const profile = profileReview(null, spec.permissionProfile ?? [])
    refusals.push(...profile.refusals.map((refusal) => ({ ...refusal, index })))
    warnings.push(...profile.warnings.map((warning) => ({ ...warning, index })))
  })
  return { refusals, warnings }
}

/** the plan as it becomes after an accepted edit; callers keep the order */
export function applyToPlan(plan: PhasePlan, edit: PlanEdit): PhasePlan {
  return plan.map((phase): PhaseSnapshot => {
    if (phase.id !== edit.phaseId) return phase
    switch (edit.kind) {
      case 'rename':
        return { ...phase, displayName: edit.displayName }
      case 'describe':
        return { ...phase, description: edit.description }
      case 'note-entry':
        return { ...phase, entryNote: edit.entryNote }
      case 'set-profile':
        return { ...phase, permissionProfile: edit.permissionProfile }
    }
  })
}
