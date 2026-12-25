import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

// The stages of a round as this page reads them: each with where it begins and
// where the next one ends it, and how it stands.

export type PhaseDto = ApiResult<typeof assessmentApi, 'assessment', 'getPhases'>['phases'][number]

/** it is over, it is the one in force, its time is still to come, or it has none */
export type StageStanding = 'over' | 'now' | 'later' | 'undated'

export interface Stage {
  readonly id: string
  readonly phaseKey: string
  readonly name: string
  readonly description: string
  /** what it waits for while it has no time */
  readonly note: string
  readonly opens: readonly string[]
  /** the questions it is open to only; none is all of them */
  readonly items: readonly string[]
  /** how many people it is open to only; null is everybody */
  readonly admits: number | null
  readonly at: number | null
  /** where the next one begins; null while that is not settled, or there is none */
  readonly until: number | null
  readonly standing: StageStanding
}

const beganAt = (phase: PhaseDto): number | null => {
  const at = phase.actualEntryAt ?? phase.plannedEntryAt
  return at === null ? null : Date.parse(at)
}

/**
 * Which stage is in force is the server's to say: a boundary that has passed is
 * written down a moment later, and a round that is over or waits to go on has
 * none, whatever its stages say of themselves.
 */
export const stagesOf = (
  phases: readonly PhaseDto[],
  currentPhaseId: string | null,
): readonly Stage[] => {
  const here = phases.findIndex(({ id }) => id === currentPhaseId)
  return phases.map((phase, index) => {
    const at = beganAt(phase)
    const next = phases[index + 1]
    return {
      id: phase.id,
      phaseKey: phase.phaseKey,
      name: phase.displayName,
      description: phase.description,
      note: phase.entryNote,
      opens: phase.permissionProfile,
      items: phase.itemScope,
      admits: phase.admits,
      at,
      until: next === undefined ? null : beganAt(next),
      standing:
        index === here
          ? 'now'
          : index < here || (here === -1 && phase.actualEntryAt !== null)
            ? 'over'
            : at === null
              ? 'undated'
              : 'later',
    }
  })
}

/** where each stage stands among the others, and what may be done about the next of them */
export interface PlanShape {
  /** the one in force; -1 while none is */
  readonly now: number
  /** the first one that has not begun; the number of stages where all of them have */
  readonly ahead: number
  /** the first one without a time; -1 where all have one */
  readonly undated: number
}

export const shapeOf = (stages: readonly Stage[]): PlanShape => {
  const begun = stages.filter(({ standing }) => standing === 'over' || standing === 'now').length
  return {
    now: stages.findIndex(({ standing }) => standing === 'now'),
    ahead: begun,
    undated: stages.findIndex(({ standing }) => standing === 'undated'),
  }
}

/** a time may be given to it now: it has one that has not come, or it is the first without */
export const takesTime = (stages: readonly Stage[], index: number): boolean => {
  const stage = stages[index]
  return (
    stage !== undefined &&
    (stage.standing === 'later' ||
      (stage.standing === 'undated' && shapeOf(stages).undated === index))
  )
}
