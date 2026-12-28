import * as stylex from '@stylexjs/stylex'
import { CalendarIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { DateRangePicker } from '@qualy/ui/date-range-picker'
import { dayBegan, dayKeyOf } from '@qualy/ui/instant'
import { Words } from '@qualy/ui/outline'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { useDocumentNow } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { DayBars, DayBarsWait, type OnDay } from '@qualy/web-table/day-bars'
import type { TrailState } from './use-trail.ts'
import * as m from '#messages'

// The days over a list: how much there was on each, and which of them are
// looked at.

const styles = stylex.create({
  band: {
    paddingBlock: '14px 16px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  stale: { opacity: 0.55 },
  over: {
    display: 'flex',
    minHeight: 26,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 4,
    marginBlockEnd: 18,
    fontSize: 14,
    lineHeight: '22px',
  },
  which: { fontWeight: 600 },
  said: { color: tokens.surfaceMutedForeground },
  failed: { color: tokens.warningForeground },
  spring: { flexGrow: 1 },
  dates: { display: 'flex', flexDirection: 'column', gap: 12 },
  name: { fontWeight: 600 },
  hint: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
})

export function DaysBand({
  trail: { place, zone, write },
  days,
  stale,
  says,
  of,
  failed,
}: {
  trail: TrailState
  days: readonly OnDay[] | undefined
  /** they are still those of what was looked at before */
  stale: boolean
  /** how much all that is listed comes to */
  says: string | null
  /** how many there were on one day, in the words of whatever they are */
  of: (day: OnDay) => string
  failed: (count: number) => string
}) {
  const now = useDocumentNow()
  const { day } = useWhen()
  if (days === undefined) {
    return (
      <div {...stylex.props(styles.band)}>
        <div {...stylex.props(styles.over)}>
          <span {...stylex.props(styles.which)}>{m.trail_days()}</span>
          <Words w={168} />
        </div>
        <DayBarsWait days={90} />
      </div>
    )
  }
  const starts = days.map((_, index) => dayBegan(now, zone, days.length - 1 - index))
  const keys = starts.map((at) => dayKeyOf(at, zone))
  const [from, to] = [keys.indexOf(place.from), keys.indexOf(place.to)]
  const range = place.from === '' ? null : ([Math.max(0, from), to] as const)
  const chosen =
    place.from === ''
      ? null
      : place.from === place.to
        ? day(Date.parse(`${place.from}T12:00:00Z`))
        : m.days_between({
            from: day(Date.parse(`${place.from}T12:00:00Z`)),
            to: day(Date.parse(`${place.to}T12:00:00Z`)),
          })
  const wrong = days.reduce((sum, one) => sum + one.failed, 0)
  return (
    <div
      data-testid="trail-days"
      aria-busy={stale}
      {...stylex.props(styles.band, stale && styles.stale)}
    >
      <div {...stylex.props(styles.over)}>
        <span {...stylex.props(styles.which)}>{chosen ?? m.trail_days()}</span>
        {says !== null && <span {...stylex.props(styles.said)}>{says}</span>}
        {wrong > 0 && place.from === '' && (
          <span {...stylex.props(styles.failed)}>{failed(wrong)}</span>
        )}
        <span {...stylex.props(styles.spring)} />
        {place.from !== '' && (
          <Button variant="ghost" size="xs" onClick={() => write({ from: '', to: '', page: '' })}>
            {m.days_all()}
          </Button>
        )}
      </div>
      <DayBars
        days={days}
        starts={starts}
        says={of}
        range={range === null || to === -1 ? null : range}
        onRange={(next) =>
          write({
            from: next === null ? '' : keys[next[0]]!,
            to: next === null ? '' : keys[next[1]]!,
            page: '',
          })
        }
      />
    </div>
  )
}

/** the same days chosen in a field, for whoever knows them */
export function DaysField({ trail: { place, write } }: { trail: TrailState }) {
  const locale = useLocale()
  const words = usePickerWords()
  return (
    <div {...stylex.props(styles.dates)}>
      <DateRangePicker
        value={{ start: place.from, end: place.to }}
        localeTag={locale}
        placeholder={m.days_placeholder()}
        monthLabel={words.month}
        yearLabel={words.year}
        onChange={({ start, end }) => {
          if ((start === '') === (end === '')) write({ from: start, to: end, page: '' })
        }}
      />
      <span {...stylex.props(styles.hint)}>{m.days_hint()}</span>
    </div>
  )
}

export function DaysKey({ trail }: { trail: TrailState }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <CalendarIcon aria-hidden />
          {m.days_key()}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" width={320}>
        <div {...stylex.props(styles.dates)}>
          <span {...stylex.props(styles.name)}>{m.days_choose()}</span>
          <DaysField trail={trail} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
