import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { parseDecimal } from '@qualy/value-schema'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { localToInstant } from '@qualy/ui/instant'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { dayKeyOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'
import type { Column } from './column.ts'
import type { Stretch } from './place.ts'
import { dayNumber, dayText } from './use-column-words.ts'
import * as m from '#messages'

// A stretch of a column's scale typed in, from here to there, for whoever
// knows the figures or has no pointer to draw it with.

const DAY_SECONDS = 86_400
/** what lies between the end of a day and the beginning of the next */
const A_MOMENT = 0.001

const styles = stylex.create({
  row: { display: 'flex', alignItems: 'center', gap: 8 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', minWidth: 0 },
  between: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
})

/** a number typed for one end; it goes out when the field is left or confirmed */
function End({
  label,
  value,
  unit,
  onChange,
}: {
  label: string
  value: number | null
  unit?: string | undefined
  onChange: (next: number | null) => void
}) {
  const said = value === null ? '' : String(value)
  const [draft, setDraft] = useState(said)
  useEffect(() => setDraft(said), [said])
  const wrong = draft.trim() !== '' && parseDecimal(draft.trim()) === null
  const send = () => {
    if (wrong || draft === said) return
    onChange(draft.trim() === '' ? null : Number(draft.trim()))
  }
  return (
    <Input
      aria-label={label}
      aria-invalid={wrong || undefined}
      inputMode="decimal"
      placeholder={label}
      value={draft}
      wrapperXstyle={styles.field}
      {...(unit === undefined ? {} : { tail: unit })}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={send}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
        event.preventDefault()
        send()
      }}
    />
  )
}

export function RangeFields({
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
  const between = (
    <span aria-hidden {...stylex.props(styles.between)}>
      {m.to()}
    </span>
  )
  if (column.kind === 'date' || column.kind === 'moment') {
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
        {between}
        {picker(m.latest(), to, true)}
      </div>
    )
  }
  // how long something waited is told in days, and kept in seconds
  const scale = column.kind === 'span' ? DAY_SECONDS : 1
  const unit = column.kind === 'span' ? m.unitDays() : undefined
  const shown = (at: number | null) => (at === null ? null : Math.round((at / scale) * 100) / 100)
  const kept = (at: number | null) => (at === null ? null : at * scale)
  return (
    <div {...stylex.props(styles.row)}>
      <End
        label={m.least()}
        value={shown(from)}
        unit={unit}
        onChange={(next) => set({ from: kept(next) })}
      />
      {between}
      <End
        label={m.most()}
        value={shown(to)}
        unit={unit}
        onChange={(next) => set({ to: kept(next) })}
      />
    </div>
  )
}
