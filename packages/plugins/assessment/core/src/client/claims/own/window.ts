import type { TimelineLike } from '../../batch/progress.ts'

// Until when a question may be handed in, by the round's own timetable.

/** a stage of the timetable, with whom and what it takes claims from */
export interface FilingStage extends TimelineLike {
  readonly submitting?: boolean | undefined
  readonly scope: {
    readonly items: readonly { readonly id: string }[] | null
    readonly participantsLimited: boolean
    readonly includesReader: boolean | null
  }
}

export type FilingWindow =
  /** it may be handed in now: until `until`, or for as long as nobody has said */
  | { readonly kind: 'open'; readonly until: number | null }
  /** not yet, but from a stage still to come */
  | { readonly kind: 'ahead'; readonly from: number | null; readonly until: number | null }
  /** not again, as far as the timetable goes */
  | { readonly kind: 'over' }

const atOf = (stage: FilingStage | undefined): number | null =>
  stage?.entry.at == null ? null : Date.parse(stage.entry.at)

export const windowOf = (stages: readonly FilingStage[], itemId: string): FilingWindow => {
  const admits = (stage: FilingStage) =>
    stage.submitting === true &&
    (!stage.scope.participantsLimited || stage.scope.includesReader === true) &&
    (stage.scope.items === null || stage.scope.items.some((item) => item.id === itemId))
  const here = stages.findIndex((stage) => stage.status === 'current')
  const from = here === -1 ? stages.findIndex((stage) => stage.status === 'future') : here
  if (from === -1) return { kind: 'over' }
  const opens = stages.findIndex((stage, index) => index >= from && admits(stage))
  if (opens === -1) return { kind: 'over' }
  const closes = stages.find((stage, index) => index > opens && !admits(stage))
  // one that does not say what it takes is no evidence of an end
  const until = closes?.submitting === undefined ? null : atOf(closes)
  return opens === here
    ? { kind: 'open', until }
    : { kind: 'ahead', from: atOf(stages[opens]), until }
}
