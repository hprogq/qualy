import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Field } from '@qualy/ui/admin'
import { DateRangePicker } from '@qualy/ui/date-range-picker'
import { Input } from '@qualy/ui/input'
import { BatchTimezoneField } from '../batch/BatchTimezoneField.tsx'
import { type Basics, daysIn } from './basics.ts'
import { NoteEditor } from './NoteEditor.tsx'
import * as m from '#messages'

// What the round is called, which days its material may carry, the clock its
// times are read on, and what is said about it on its first page.

const styles = stylex.create({
  form: { display: 'flex', maxWidth: 584, flexDirection: 'column', gap: 20 },
  // side by side while each has room for a date range
  pair: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
    alignItems: 'start',
    gap: 20,
  },
})

export function BasicsPanel({
  shown,
  onChange,
  editable,
}: {
  shown: Basics
  onChange: (change: Partial<Basics>) => void
  editable: boolean
}) {
  const locale = useLocale()
  const days = daysIn(shown.range)
  return (
    <div {...stylex.props(styles.form)}>
      <Field
        label={m.settings_name()}
        required
        error={shown.name.trim() === '' ? m.settings_nameMissing() : undefined}
      >
        {(id, control) => (
          <Input
            id={id}
            {...control}
            value={shown.name}
            maxLength={255}
            disabled={!editable}
            autofill={false}
            placeholder={m.batch_namePlaceholder()}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <div {...stylex.props(styles.pair)}>
        <Field
          label={m.batch_materialRange()}
          required
          hint={days === null ? m.settings_rangeHalf() : m.settings_rangeAbout({ days })}
        >
          {(id) => (
            <DateRangePicker
              id={id}
              value={shown.range}
              disabled={!editable}
              onChange={(range) => onChange({ range })}
              placeholder={m.action_pickDateRange()}
              localeTag={locale}
              monthLabel={commonMessages.calendar_month()}
              yearLabel={commonMessages.calendar_year()}
            />
          )}
        </Field>
        <BatchTimezoneField
          value={shown.timezone}
          disabled={!editable}
          onChange={(timezone) => onChange({ timezone })}
        />
      </div>
      <Field label={m.settings_note()} hint={m.settings_noteHint()}>
        {(id, control) => (
          <NoteEditor
            id={id}
            label={m.settings_note()}
            describedBy={control['aria-describedby']}
            value={shown.note}
            disabled={!editable}
            onChange={(note) => onChange({ note })}
          />
        )}
      </Field>
    </div>
  )
}
