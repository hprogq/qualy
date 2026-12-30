import type { FlowStage } from '../batch/flow.ts'

// The stages of the round in front, across the foot of the page. A few stand
// side by side as they are; of many, the one in hand and those next to it do,
// and the rest is gathered at the ends with how many it is.

/** a stage in a place of its own, or several gathered in one */
export type Place =
  | { readonly kind: 'stage'; readonly index: number }
  | { readonly kind: 'behind' | 'more'; readonly from: number; readonly to: number }

/** as many as stand side by side as they are */
export const SIDE_BY_SIDE = 6
/** and as many places as there are once some of them are gathered */
const GATHERED = 5

export const placesOf = (stages: readonly FlowStage[]): readonly Place[] => {
  const each = stages.map((_, index): Place => ({ kind: 'stage', index }))
  if (stages.length <= SIDE_BY_SIDE) return each
  // of a round with none in hand: the first ones if all are to come, and the last if all are over
  const here = stages.findIndex(({ status }) => status === 'current')
  const now =
    here !== -1
      ? here
      : Math.max(
          0,
          stages.findIndex(({ status }) => status === 'future') === -1
            ? stages.length - 1
            : stages.findIndex(({ status }) => status === 'future'),
        )
  const last = stages.length - 1
  // what is left of the five for either side, leaning to where there are more of them
  const before = Math.min(now, now >= last - 1 ? GATHERED - 1 - (last - now) : 2)
  const after = GATHERED - 1 - before
  const gathersBehind = now > before
  const gathersMore = last - now > after
  const from = gathersBehind ? now - before + 1 : 0
  const to = gathersMore ? now + after - 1 : last
  return [
    ...(gathersBehind ? [{ kind: 'behind', from: 0, to: from - 1 } as const] : []),
    ...each.slice(from, to + 1),
    ...(gathersMore ? [{ kind: 'more', from: to + 1, to: last } as const] : []),
  ]
}
