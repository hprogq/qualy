import type { FlowStage } from '../batch/flow.ts'
import { useWhen } from '@qualy/web-runtime/when'
import type { Stand } from './stand.ts'
import * as m from '#messages'

/** what is left of a stage, or when it is */
export const useStageLeft = (stages: readonly FlowStage[], stand: Stand) => {
  const when = useWhen()
  return (index: number): string => {
    const stage = stages[index]!
    if (stage.status === 'ended') return m.times_ended()
    if (stage.status === 'current')
      return stand.left === null ? m.times_running() : (stand.text ?? '')
    return stage.at === null ? m.desk_noTime() : m.desk_begins({ at: when.day(stage.at) })
  }
}
