import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { readableZone, yearOf } from '@qualy/ui/instant'

/** the day a round ended, on its own clock: always with its year, or without it under a heading that says it */
export const useEndedDay = (zone: string) => {
  const locale = useLocale()
  const clock = readableZone(zone)
  return {
    whole: (at: number) => formatDateTime(new Date(at), locale, 'short-date', clock),
    inYear: (at: number) => formatDateTime(new Date(at), locale, 'short-month-day', clock),
  }
}

/** the year something fell in, on a clock */
export const yearIn = (at: number, zone: string): number => yearOf(at, readableZone(zone))
