import type { SupportedLocale } from '@qualy/i18n-contract'
import { wallClockOf } from '@qualy/ui/instant'
import { formatDateTime } from '@qualy/web-i18n'
import { useDocumentNow, useDocumentZone } from '@qualy/web-runtime'
import * as m from '#messages'

/**
 * When, as short as it can be said and still be exact enough to act on:
 * today and yesterday by the clock, this year as the day and the clock,
 * earlier years as the day alone. Written in the reader's own calendar words
 * ("8月29日 14:30", "Aug 29, 14:30") rather than as digits between dots, which
 * in a column of numbers read as one more number.
 */
/** Use the same calendar on the server and the first hydration frame. */
export function useShortWhen() {
  const now = new Date(useDocumentNow())
  const zone = useDocumentZone()
  return (at: string, locale: SupportedLocale) => shortWhen(at, locale, now, zone)
}

export function shortWhen(
  at: string,
  locale: SupportedLocale,
  now: Date = new Date(),
  timezone?: string,
): string {
  const date = new Date(at)
  const year = (day: Date) => wallClockOf(day.getTime(), timezone).year
  const startOf = (day: Date) => {
    const wall = wallClockOf(day.getTime(), timezone)
    return Date.UTC(wall.year, wall.month - 1, wall.day)
  }
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000)
  if (days === 0) return m.when_today({ time: formatDateTime(date, locale, 'clock', timezone) })
  if (days === 1) return m.when_yesterday({ time: formatDateTime(date, locale, 'clock', timezone) })
  return formatDateTime(
    date,
    locale,
    year(date) === year(now) ? 'month-day-clock' : 'short-date',
    timezone,
  )
}

/** the moment in full, for a page that names one thing */
export function fullWhen(at: string, locale: SupportedLocale): string {
  return formatDateTime(new Date(at), locale, 'year-month-day-clock')
}
