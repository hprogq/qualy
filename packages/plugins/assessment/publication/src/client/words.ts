import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useBatchZone, useWhen, useZoneLabel } from '@qualy/plugin-assessment/client/round'
import * as m from '#messages'
import type { PublicationAudience, PublicationRound, PublicationSummary } from './api.ts'

// How a publication is spoken of, once for every place that speaks of it.

/** a moment to the second, which is how the moment a result is of is told */
export function useMoment(): (at: string) => string {
  const locale = useLocale()
  const zone = useBatchZone()
  return (at) => formatDateTime(new Date(at), locale, 'event-time', zone)
}

/** the clock those moments are read on, as its reader names it */
export function useClock(at?: string): string {
  return useZoneLabel(useBatchZone(), at === undefined ? undefined : Date.parse(at))?.label ?? ''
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

/** the kind of unit something is counted within, by its name */
export const unitTypeName = (round: Pick<PublicationRound, 'unitTypes'>, id: string | null) =>
  id === null ? null : (round.unitTypes.find((type) => type.id === id)?.name ?? null)

/** what is shown of the others, and to whom */
export const othersWords = (
  audience: PublicationAudience,
  round: Pick<PublicationRound, 'unitTypes'>,
): string => {
  const shown = m.others_shown({ shown: audience.others })
  const within = unitTypeName(round, audience.within)
  return audience.others === 'none' || within === null
    ? shown
    : m.others_within({ shown, unit: within })
}

export const ranksWords = (
  audience: PublicationAudience,
  round: Pick<PublicationRound, 'unitTypes'>,
): string =>
  !audience.ranks
    ? m.ranks_off()
    : m.ranks_within({ unit: unitTypeName(round, audience.rankWithin) ?? 'none' })

interface Checked {
  readonly intact: boolean
  readonly frame: boolean
  readonly differences: number
}

/** a publication is what it was, and comes out of the record of the round again */
export const checksOut = ({ intact, frame, differences }: Checked): boolean =>
  intact && frame && differences === 0

export const checkWords = (found: Checked): string =>
  checksOut(found)
    ? m.check_passed()
    : m.check_failed({
        what: !found.intact ? 'copy' : !found.frame ? 'rules' : 'people',
        count: found.differences,
      })
