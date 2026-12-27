import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { DatePicker } from '@qualy/ui/date-picker'
import { dayKeyOf } from '@qualy/ui/instant'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { useLocale } from '@qualy/web-i18n'
import { useDocumentNow } from '@qualy/web-runtime'
import { useClockZone } from '@qualy/web-runtime/when'
import type { Term } from './use-term.ts'
import * as m from '#messages'

const styles = stylex.create({
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  day: { width: 200 },
})

/** until when a role is held */
export function TermField({ term }: { term: Term }) {
  const phone = useIsMobile()
  const locale = useLocale()
  const zone = useClockZone()
  const now = useDocumentNow()
  return (
    <Field label={m.role_until()} {...(term.past ? { error: m.error_grantTermPast() } : {})}>
      {() => (
        <div {...stylex.props(styles.row)}>
          <ToggleGroup
            aria-label={m.role_until()}
            size={phone ? 'touch' : 'sm'}
            value={term.way}
            onValueChange={(next) => next !== '' && term.setWay(next as Term['way'])}
          >
            <ToggleGroupItem value="open">{m.role_forGood()}</ToggleGroupItem>
            <ToggleGroupItem value="day">{m.role_untilDay()}</ToggleGroupItem>
          </ToggleGroup>
          {term.way === 'day' && (
            <DatePicker
              aria-label={m.role_untilDay()}
              value={term.day}
              min={dayKeyOf(now, zone)}
              onChange={term.setDay}
              placeholder={m.role_pickDay()}
              localeTag={locale}
              monthLabel={m.role_month()}
              yearLabel={m.role_year()}
              xstyle={styles.day}
            />
          )}
        </div>
      )}
    </Field>
  )
}
