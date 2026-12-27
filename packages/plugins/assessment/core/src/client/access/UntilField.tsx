import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import { DatePicker } from '@qualy/ui/date-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { useWhen } from '@qualy/web-runtime/when'
import { dayKeyOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'
import type { Until, UntilWay } from './use-until.ts'
import * as m from '#messages'

const styles = stylex.create({
  field: { display: 'flex', flexDirection: 'column', gap: 8 },
  name: { fontSize: 14, lineHeight: '20px', fontWeight: 500 },
  says: { fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
  wrong: { color: tokens.danger },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  day: { width: 200 },
})

/** until when: as long as the round runs, as long as one of its stages does, or through a day */
export function UntilField({ until }: { until: Until }) {
  const phone = useIsMobile()
  const when = useWhen()
  const locale = useLocale()
  const zone = useClockZone()
  const { way, stage, stages, at } = until
  return (
    <div role="group" aria-label={m.access_columnUntil()} {...stylex.props(styles.field)}>
      <span {...stylex.props(styles.name)}>{m.access_columnUntil()}</span>
      <div>
        <ToggleGroup
          aria-label={m.access_columnUntil()}
          size={phone ? 'touch' : 'sm'}
          value={way}
          onValueChange={(next) => until.setWay(next as UntilWay)}
        >
          <ToggleGroupItem value="end">{m.access_untilEnd()}</ToggleGroupItem>
          {stage !== null && (
            <ToggleGroupItem value="stage">
              {m.access_untilStage({ stage: stage.name })}
            </ToggleGroupItem>
          )}
          <ToggleGroupItem value="day">{m.access_untilDay()}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {way === 'stage' && stage !== null && (
        <div {...stylex.props(styles.row)}>
          {stages.length > 1 && (
            <Select value={stage.id} onValueChange={until.setStage}>
              <SelectTrigger size="sm" aria-label={m.access_whichStage()}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stages.map(({ id, name }) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <span {...stylex.props(styles.says)}>
            {m.access_endsAt({ at: when.until(stage.at) })}
          </span>
        </div>
      )}
      {way === 'day' && (
        <div {...stylex.props(styles.row)}>
          <DatePicker
            aria-label={m.access_untilDay()}
            value={until.day}
            min={dayKeyOf(Date.now(), zone)}
            onChange={until.setDay}
            placeholder={m.access_pickDay()}
            localeTag={locale}
            monthLabel={m.access_month()}
            yearLabel={m.access_year()}
            xstyle={styles.day}
          />
          {at !== null && (
            <span {...stylex.props(styles.says, until.past && styles.wrong)}>
              {until.past ? m.access_refusedPast() : m.access_endsAt({ at: when.until(at) })}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
