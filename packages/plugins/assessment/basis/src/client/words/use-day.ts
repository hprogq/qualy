import { formatDateTime, useLocale } from '@qualy/web-i18n'

/** a day of the calendar, which is the same day wherever it is read */
export const useDay = (): ((day: string) => string) => {
  const locale = useLocale()
  return (day) => formatDateTime(new Date(`${day}T00:00:00Z`), locale, 'short-date', 'UTC')
}
