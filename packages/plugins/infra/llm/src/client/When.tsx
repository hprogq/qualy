import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useHydrating } from '@qualy/ui/use-hydrating'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  time: { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  // as wide as the time it holds the place of
  bone: {
    display: 'inline-block',
    width: '9.5em',
    height: '0.8em',
    borderRadius: 4,
    backgroundColor: tokens.surfaceMuted,
  },
})

/** a moment in the reader's own time zone, which only their browser knows */
export function When({ at }: { at: string }) {
  const locale = useLocale()
  const hydrating = useHydrating()
  return (
    <time dateTime={at} {...stylex.props(styles.time)}>
      {hydrating ? (
        <span aria-hidden {...stylex.props(styles.bone)} />
      ) : (
        formatDateTime(new Date(at), locale, 'year-month-day-clock')
      )}
    </time>
  )
}
