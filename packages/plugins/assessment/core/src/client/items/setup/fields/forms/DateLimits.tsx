import * as stylex from '@stylexjs/stylex'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { useLocale } from '@qualy/web-i18n'
import { DatePicker } from '@qualy/ui/date-picker'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { lastDay } from '../../../../entry/model.ts'
import { Labelled } from './parts.tsx'
import * as m from '#messages'

const styles = stylex.create({
  line: { display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' },
  words: { minWidth: 0, flexGrow: 1 },
  name: {
    display: 'block',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '21px',
    fontWeight: 500,
  },
  says: {
    display: 'block',
    fontSize: { default: 12.5, [breakpoints.phone]: 13.5 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  pair: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 },
  end: {
    display: 'grid',
    gridTemplateColumns: '64px minmax(0, 1fr)',
    alignItems: 'center',
    gap: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
  },
})

/** a day that is not taken apart at the end of a line: nothing is seen of the joiners */
const unbroken = (day: string) => day.replaceAll('-', '\u2060-\u2060')

/** which days are taken: those of the round alone, and between which two */
export function DateLimits({
  materialRange,
  within,
  from,
  until,
  bounded = false,
  onWithin,
  onFrom,
  onUntil,
}: {
  materialRange: { readonly start: string; readonly end: string }
  within: boolean
  from: string
  until: string
  /** no day outside of the round's own can be set */
  bounded?: boolean
  onWithin: (within: boolean) => void
  onFrom: (day: string) => void
  onUntil: (day: string) => void
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const last = lastDay(materialRange.end)
  /** an end that is left open is the round's own where only its days count, and none otherwise */
  const open = (day: string) =>
    within ? { placeholderDay: day } : { placeholder: m.setup_dayAny() }
  const picker = {
    clearLabel: words.clear,
    localeTag: locale,
    monthLabel: words.month,
    yearLabel: words.year,
    ...(bounded ? { min: materialRange.start, max: last } : {}),
  }
  return (
    <>
      <label {...stylex.props(styles.line)}>
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.name)}>{m.items_dateInRange()}</span>
          <span {...stylex.props(styles.says)}>
            {m.items_dateWindow({ from: unbroken(materialRange.start), until: unbroken(last) })}
          </span>
        </span>
        <Switch
          aria-label={m.items_dateInRange()}
          data-testid="date-in-range"
          checked={within}
          onCheckedChange={onWithin}
        />
      </label>
      <Labelled name={m.setup_dayRange()}>
        <span {...stylex.props(styles.pair)}>
          <span {...stylex.props(styles.end)}>
            {m.items_fieldMinDate()}
            <DatePicker
              {...picker}
              {...open(materialRange.start)}
              aria-label={m.items_fieldMinDate()}
              value={from === '' ? null : from}
              onChange={(next) => onFrom(next ?? '')}
            />
          </span>
          <span {...stylex.props(styles.end)}>
            {m.items_fieldMaxDate()}
            <DatePicker
              {...picker}
              {...open(last)}
              aria-label={m.items_fieldMaxDate()}
              value={until === '' ? null : until}
              onChange={(next) => onUntil(next ?? '')}
            />
          </span>
        </span>
      </Labelled>
    </>
  )
}
