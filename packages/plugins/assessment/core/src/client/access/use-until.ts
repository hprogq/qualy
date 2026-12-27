import { useMemo, useState } from 'react'
import { localToInstant } from '@qualy/ui/instant'
import { useNow } from '../batch/use-now.ts'
import { useClockZone } from '@qualy/web-runtime/when'
import { endsAhead } from './stage-scale.ts'
import { useStageSpans } from './use-stage-spans.ts'

// Until when somebody may act in the round: until it ends, until one of its
// stages does, or through a day.

export type UntilWay = 'end' | 'stage' | 'day'

/** the end of a day on the round's clock: the first moment of the one after it */
export const endOfDay = (day: string, zone: string | undefined): number | null => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (parts === null) return null
  const next = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]) + 1))
  const at = localToInstant(`${next.toISOString().slice(0, 10)} 00:00:00`, zone)
  return at === null ? null : Date.parse(at)
}

export const useUntil = (batchId: string, first: UntilWay = 'end') => {
  const now = useNow()
  const zone = useClockZone()
  const spans = useStageSpans(batchId)
  const stages = useMemo(() => endsAhead(spans, now), [spans, now])
  const [way, setWay] = useState<UntilWay>(first)
  const [stageId, setStageId] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  // the last stage there is an end to: past it nothing is left to do but close
  const stage = stages.find(({ id }) => id === stageId) ?? stages.at(-1) ?? null
  const chosen: UntilWay = way === 'stage' && stage === null ? 'end' : way
  const at =
    chosen === 'end'
      ? null
      : chosen === 'stage'
        ? stage!.at
        : day === null
          ? null
          : endOfDay(day, zone)
  /** a day still to be named, or one that is over */
  const wrong = chosen === 'day' && (at === null || at <= now)
  return {
    way: chosen,
    setWay,
    stages,
    stage,
    setStage: setStageId,
    day,
    setDay,
    /** null for as long as the round runs */
    at,
    until: at === null ? null : new Date(at).toISOString(),
    wrong,
    past: chosen === 'day' && at !== null && at <= now,
  }
}
export type Until = ReturnType<typeof useUntil>
