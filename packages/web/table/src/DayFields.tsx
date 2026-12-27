import * as stylex from '@stylexjs/stylex'
import { DatePicker } from '@qualy/ui/date-picker'
import { dayKeyOf, localToInstant } from '@qualy/ui/instant'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { useClockZone } from '@qualy/web-runtime/when'
import type { Column } from './column.ts'
import type { Stretch } from './place.ts'
import { dayNumber, dayText } from './use-column-words.ts'
import * as m from '#messages'

// A stretch of days, from one to another, each picked from a calendar.

/** what lies between the end of a day and the beginning of the next */
const A_MOMENT = 0.001

const styles = stylex.create({
  row: { display: 'flex', alignItems: 'center', gap: 8 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', minWidth: 0 },
  between: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
})

export function DayFields({
  column,
  stretch,
  onChange,
}: {
  column: Column
  stretch: Stretch | null
  onChange: (next: Stretch | null) => void
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const zone = useClockZone()
  const { from, to } = stretch ?? { from: null, to: null }
  const set = (next: Partial<Stretch>) => {
    const both = { from, to, ...next }
    onChange(both.from === null && both.to === null ? null : both)
  }
  const moment = column.kind === 'moment'
  // a moment is narrowed by whole days of the batch's own calendar
  const begins = (day: string) => Date.parse(localToInstant(`${day}T00:00`, zone) ?? '') / 1000
  const read = (at: number | null) =>
    at === null ? null : moment ? dayKeyOf(at * 1000, zone) : dayText(at)
  const written = (day: string | null, end: boolean) =>
    day === null
      ? null
      : !moment
        ? dayNumber(day)
        : end
          ? begins(dayText(dayNumber(day) + 1)) - A_MOMENT
          : begins(day)
  const picker = (label: string, at: number | null, end: boolean) => (
    <DatePicker
      aria-label={label}
      value={read(at)}
      placeholder={label}
      clearLabel={words.clear}
      localeTag={locale}
      monthLabel={words.month}
      yearLabel={words.year}
      xstyle={styles.field}
      onChange={(day) => set(end ? { to: written(day, true) } : { from: written(day, false) })}
    />
  )
  return (
    <div {...stylex.props(styles.row)}>
      {picker(m.earliest(), from, false)}
      <span aria-hidden {...stylex.props(styles.between)}>
        {m.to()}
      </span>
      {picker(m.latest(), to, true)}
    </div>
  )
}
