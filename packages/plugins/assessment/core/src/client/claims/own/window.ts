import { nextTaking, takes, type TakingStage } from '../../../phase/taking.ts'
import type { TimelineLike } from '../../batch/flow.ts'

// Until when a question may be handed in, by the round's own timetable.

/** a stage of the timetable, with whom and what it takes claims from */
export type FilingStage = TimelineLike & TakingStage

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
  const opens = nextTaking(stages, itemId)
  if (opens === -1) return { kind: 'over' }
  const closes = stages.find((stage, index) => index > opens && !takes(stage, itemId))
  // one that does not say what it takes is no evidence of an end
  const until = closes?.submitting === undefined ? null : atOf(closes)
  return stages[opens]!.status === 'current'
    ? { kind: 'open', until }
    : { kind: 'ahead', from: atOf(stages[opens]), until }
}
