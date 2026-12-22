import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useDocumentZone } from '@qualy/web-runtime'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  time: { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
})

/** a moment on the reader's own clock, which the server knows from their last visit */
export function When({ at }: { at: string }) {
  const locale = useLocale()
  const zone = useDocumentZone()
  return (
    <time dateTime={at} {...stylex.props(styles.time)}>
      {formatDateTime(new Date(at), locale, 'year-month-day-clock', zone)}
    </time>
  )
}
