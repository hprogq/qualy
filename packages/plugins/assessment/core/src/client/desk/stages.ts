import type { FlowStage } from '../batch/flow.ts'
import type { FilingStage } from '../claims/own/window.ts'
import * as m from '#messages'

/** when the reviewing under way ends, or the next there will be; null where nobody has said or it is over */
export const reviewingEnds = (
  stages: readonly (Pick<FilingStage, 'status' | 'entry'> & {
    readonly reviewing?: boolean | undefined
  })[],
): number | null => {
  const here = stages.findIndex((stage) => stage.status === 'current')
  const from = here === -1 ? stages.findIndex((stage) => stage.status === 'future') : here
  if (from === -1) return null
  const opens = stages.findIndex((stage, index) => index >= from && stage.reviewing === true)
  if (opens === -1) return null
  const closes = stages.find((stage, index) => index > opens && stage.reviewing !== true)
  // one that does not say what it opens is no evidence of an end
  return closes?.reviewing === undefined || closes.entry.at === null
    ? null
    : Date.parse(closes.entry.at)
}

/** the stage in force, and how far through it the round is */
export const inForceOf = (
  stages: readonly FlowStage[],
  now: number,
): {
  readonly index: number
  readonly stage: FlowStage | null
  /** how much of it has gone, from 0 to 1; null where it has no end, or no beginning anybody noted */
  readonly spent: number | null
} => {
  const index = stages.findIndex((stage) => stage.status === 'current')
  const stage = stages[index] ?? null
  if (stage === null || stage.at === null || stage.until === null || stage.until <= stage.at)
    return { index, stage, spent: null }
  return {
    index,
    stage,
    spent: Math.min(1, Math.max(0, (now - stage.at) / (stage.until - stage.at))),
  }
}

/** whom and what a stage is for, where that is not everybody and everything */
export const scopeOf = (
  stage: FlowStage,
  listed: (items: readonly string[]) => string,
): readonly string[] => [
  ...(stage.onlyItems === null
    ? []
    : [
        stage.onlyItems.length === 0
          ? m.flow_scopeSome()
          : m.flow_scopeItems({ items: listed(stage.onlyItems) }),
      ]),
  ...(!stage.somePeople
    ? []
    : [
        stage.forReader === null
          ? m.flow_scopePeople()
          : stage.forReader
            ? m.flow_scopeYou()
            : m.flow_scopeNotYou(),
      ]),
]
