import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useReaderZone } from '@qualy/web-runtime/when'

/** the day something was published on, with its year: a list of these goes over many */
export const usePublished = (): ((at: string) => string) => {
  const locale = useLocale()
  const zone = useReaderZone()
  return (at) => formatDateTime(new Date(at), locale, 'short-date', zone)
}
