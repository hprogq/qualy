import { calendarDaysBetween } from '@qualy/ui/instant'
import { useDocumentNow } from '@qualy/web-runtime/document-now'
import { useReaderZone, useWhen } from '@qualy/web-runtime/when'

/** when something was brought in: by the minute today and yesterday, and by the day before that */
export const useBrought = (): ((at: string) => string) => {
  const when = useWhen()
  const now = useDocumentNow()
  const zone = useReaderZone()
  return (moment) => {
    const at = Date.parse(moment)
    return calendarDaysBetween(at, now, zone) < 2 ? when.lately(at) : when.day(at)
  }
}
