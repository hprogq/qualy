import { useList } from '@qualy/web-i18n'
import type { PhaseGatedCode } from '../../permission-codes.ts'
import type { FlowStage } from '../batch/flow.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { OPERATION_ORDER } from '../phase/operation-words.ts'
import { type ActKind, standingOf } from './acts.ts'
import { leftWord } from './words.ts'
import * as m from '#messages'

/** the acts a round tells this reader of, in the order they are asked for */
export const codesOf = (stages: readonly FlowStage[]): readonly PhaseGatedCode[] =>
  OPERATION_ORDER.filter((code) =>
    stages.some((stage) => stage.operations?.includes(code) === true),
  )

export interface ActSaid {
  readonly kind: ActKind
  /** how it stands now, and until or since when */
  readonly now: { readonly text: string; readonly at: string | null }
  /** what comes of it later; null where nothing does */
  readonly after: { readonly text: string; readonly at: string | null } | null
  /** the only items that is for */
  readonly only: string | null
}

/** how one act stands, in the words of every timetable */
export const useActSaid = (
  stages: readonly FlowStage[],
  now: number,
): ((code: PhaseGatedCode) => ActSaid) => {
  const when = useWhen()
  const listed = useList()
  return (code) => {
    const { kind, here, next, past, left } = standingOf(code, stages, now)
    const nameOf = (index: number) => stages[index]?.name ?? ''
    const current =
      here !== undefined
        ? {
            text: left === null ? m.times_open() : m.claims_timeLeft({ left: leftWord(left) }),
            at:
              here.until !== null
                ? m.deadline_at({ at: when.until(here.until) })
                : here.last < stages.length - 1
                  ? m.times_closesWith({ stage: nameOf(here.last) })
                  : null,
          }
        : past !== undefined
          ? {
              text: m.times_shut(),
              at: past.until === null ? null : m.deadline_at({ at: when.until(past.until) }),
            }
          : { text: m.times_ahead(), at: null }
    if (next === undefined) return { kind, now: current, after: null, only: null }
    const before = here !== undefined || past !== undefined
    const text =
      next.from === null
        ? (before ? m.times_againWith : m.times_opensWith)({ stage: nameOf(next.first) })
        : // one that goes on at once, for less than before, does not open again
          here !== undefined && here.last === next.first - 1
          ? m.times_onward({ at: when.moment(next.from) })
          : (before ? m.times_again : m.times_opensAt)({ at: when.moment(next.from) })
    return {
      kind,
      now: current,
      after: {
        text,
        at: next.until === null ? null : m.deadline_at({ at: when.until(next.until) }),
      },
      only:
        next.only === null
          ? null
          : next.only.length === 0
            ? m.times_someItems()
            : listed(next.only),
    }
  }
}
