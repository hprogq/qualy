import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useBatchZone, useWhen } from '@qualy/plugin-assessment/client/round'
import * as m from '#messages'
import type { PublicationStage, PublicationSummary } from './api.ts'

// How a publication is spoken of, once for every place that speaks of it.

/** a moment to the second, which is how the moment a result is of is told */
export function useMoment(): (at: string) => string {
  const locale = useLocale()
  const zone = useBatchZone()
  return (at) => formatDateTime(new Date(at), locale, 'event-time', zone)
}

/** from when to when it can be read; null where no beginning is known */
export function useOpenWords(): (opensAt: string | null, closesAt: string | null) => string | null {
  const { moment, span } = useWhen()
  return (opensAt, closesAt) => {
    if (opensAt === null) return null
    const from = Date.parse(opensAt)
    const to = closesAt === null ? null : Date.parse(closesAt)
    return span(from, to) ?? m.window_from({ from: moment(from) })
  }
}

type Window = Pick<
  PublicationSummary,
  'state' | 'opensAt' | 'closesAt' | 'timing' | 'stage' | 'confirmedAt'
>

/** when it is open, or what that waits for */
export function useWindowWords(): (publication: Window) => string {
  const { moment } = useWhen()
  const open = useOpenWords()
  return ({ opensAt, closesAt, timing, stage }) => {
    if (timing.kind === 'stage' && stage === null) return m.window_stageGone()
    const known = open(opensAt, closesAt)
    if (known !== null) return known
    if (timing.kind === 'stage') return m.window_stageUntimed({ stage: stage!.name })
    return closesAt === null
      ? m.window_onConfirming()
      : m.window_onConfirmingUntil({ to: moment(Date.parse(closesAt)) })
  }
}

/** how long a stage of the round lasts, or that nobody has said */
export function useStageWindow(): (stage: Pick<PublicationStage, 'startsAt' | 'endsAt'>) => string {
  const open = useOpenWords()
  return ({ startsAt, endsAt }) => open(startsAt, endsAt) ?? m.following_undated()
}
