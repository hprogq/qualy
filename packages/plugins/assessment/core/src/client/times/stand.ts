import type { FlowStage } from '../batch/flow.ts'
import { useDeadlineNow } from '../batch/deadline-clock.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { kindOfLeft } from './acts.ts'
import { leftWord } from './words.ts'
import * as m from '#messages'

// Where a round is, as every head of it says: the stage in force and what is
// left of it, or what there is to say while none is.

export interface Stand {
  readonly now: number
  /** the stage in force; -1 while none is */
  readonly index: number
  readonly stage: FlowStage | null
  readonly name: string
  /** what is left of it, or how long it has gone on; null where neither can be said */
  readonly text: string | null
  /** when it ends, in full */
  readonly ends: string | null
  /** how long until it ends; null where nobody has said */
  readonly left: number | null
  /** how much of it is left, from 0 to 1; null without an end or a beginning */
  readonly full: number | null
  readonly loud: 'open' | 'soon' | 'last'
}

export const useStand = (
  stages: readonly FlowStage[],
  status: 'draft' | 'active' | 'archived',
  /** the clock it is told by, where the page around it is not about this round */
  zone?: string,
): Stand => {
  const when = useWhen(zone)
  const index = stages.findIndex((stage) => stage.status === 'current')
  const stage = stages[index] ?? null
  // over the last stage of a round nothing ends any more
  const until = status === 'archived' ? null : (stage?.until ?? null)
  const now = useDeadlineNow(until)
  const first = stages.find((one) => one.status === 'future')
  if (stage === null || status === 'archived')
    return {
      now,
      index: status === 'archived' ? -1 : index,
      stage: null,
      name:
        status === 'archived'
          ? m.status_archived()
          : status === 'draft' ||
              (first !== undefined && !stages.some((one) => one.status === 'ended'))
            ? m.desk_notBegun()
            : m.desk_between(),
      text:
        first?.at == null || status === 'archived'
          ? null
          : m.desk_begins({ at: when.day(first.at) }),
      ends:
        first?.at == null || status === 'archived'
          ? null
          : m.desk_begins({ at: when.moment(first.at) }),
      left: null,
      full: null,
      loud: 'open',
    }
  const left = until === null ? null : Math.max(0, until - now)
  return {
    now,
    index,
    stage,
    name: stage.name,
    text:
      left !== null
        ? m.claims_timeLeft({ left: leftWord(left) })
        : stage.at === null
          ? null
          : m.times_since({ span: leftWord(Math.max(60_000, now - stage.at)) }),
    ends: until === null ? null : m.times_ends({ at: when.until(until) }),
    left,
    full:
      left === null || stage.at === null || until === null || until <= stage.at
        ? null
        : Math.min(1, left / (until - stage.at)),
    loud: left === null ? 'open' : kindOfLeft(left),
  }
}
