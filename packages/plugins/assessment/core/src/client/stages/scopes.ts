import { narrowsByItem } from '../phase/scope.ts'
import type { Stage } from './plan.ts'
import * as m from '#messages'

/** something it opens can be held to some questions and some people */
export const opensFiling = (stage: Stage): boolean => narrowsByItem(stage.opens)

/** what and whom a stage is open to, in as few words as a column has room for */
export const scopeSaid = ({ items, admits }: Stage): string => {
  const some = [
    items.length === 0 ? null : m.stages_someItems({ count: items.length }),
    admits === null ? null : m.stages_somePeople({ count: admits }),
  ].filter((one) => one !== null)
  return some.length === 0 ? m.stages_everything() : some.join(m.records_comma())
}
