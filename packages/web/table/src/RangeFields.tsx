import { Suspense, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { parseDecimal } from '@qualy/value-schema'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from './column.ts'
import { DayFields } from './day-fields.ts'
import type { Stretch } from './place.ts'
import * as m from '#messages'

// A stretch of a column's scale typed in, from here to there, for whoever
// knows the figures or has no pointer to draw it with.

const DAY_SECONDS = 86_400

const styles = stylex.create({
  row: { display: 'flex', alignItems: 'center', gap: 8 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', minWidth: 0 },
  // as tall as the fields that are on their way
  waits: { minHeight: 36 },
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
  const { from, to } = stretch ?? { from: null, to: null }
  const set = (next: Partial<Stretch>) => {
    const both = { from, to, ...next }
    onChange(both.from === null && both.to === null ? null : both)
  }
  if (column.kind === 'date' || column.kind === 'moment') {
    return (
      <Suspense fallback={<div {...stylex.props(styles.row, styles.waits)} />}>
        <DayFields column={column} stretch={stretch} onChange={onChange} />
      </Suspense>
    )
  }
  const between = (
    <span aria-hidden {...stylex.props(styles.between)}>
      {m.to()}
    </span>
  )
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
