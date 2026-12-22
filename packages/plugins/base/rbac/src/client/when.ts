import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useDocumentNow, useDocumentZone } from '@qualy/web-runtime'
import { wallClockOf } from '@qualy/ui/instant'

// An instant as a grant's window is read: the day and the minute, the year
// only when it is not this one. Through Intl, so the reader's locale decides
// the order of the parts and the words between them.

export const useMoment = () => {
  const locale = useLocale()
  const zone = useDocumentZone()
  const thisYear = wallClockOf(useDocumentNow(), zone).year
  return (iso: string) => {
    const at = new Date(iso)
    return formatDateTime(
      at,
      locale,
      wallClockOf(at.getTime(), zone).year === thisYear
        ? 'month-day-short-time'
        : 'year-month-day-short-time',
      zone,
    )
  }
}
