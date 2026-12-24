import * as stylex from '@stylexjs/stylex'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { Kbd, KbdGroup } from '@qualy/ui/kbd'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import type { EvidenceFieldSpec } from '../../entry/EvidenceForm.tsx'
import { offeredOptions } from '../../entry/model.ts'
import { Choice } from '../../items/Choice.tsx'
import { KEEP_THEIRS, suggestionDraftInvalid } from './suggestion.ts'

// One field of a claim as its reviewer suggests it be filled.

const styles = stylex.create({
  rowName: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 14,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  rowTheirs: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
  },
  rowStruck: {
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
  },
  suggestInput: {
    height: 32,
    fontSize: 14,
  },
  suggestSeat: { display: 'block', minWidth: 0 },
  // the same two looks, for a widget that takes one style at a time
  suggestPickChanged: {
    height: 32,
    fontSize: 14,
    borderColor: tokens.focusRing,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
  },
  suggestPickIdle: {
    height: 32,
    fontSize: 14,
    backgroundColor: `color-mix(in oklab, ${tokens.input} 10%, transparent)`,
    color: tokens.mutedForeground,
  },
  suggestChanged: {
    borderColor: tokens.focusRing,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
  },
  suggestIdle: {
    backgroundColor: `color-mix(in oklab, ${tokens.input} 10%, transparent)`,
    color: tokens.mutedForeground,
  },
})

/**
 * One field of the comparison: what they wrote, and what would replace it.
 * The box starts empty - empty is "keep theirs" - and a box that has been
 * written in stops looking like the empty ones around it.
 */
export function FieldRow({
  slot,
  field,
  original,
  value,
  keepLabel,
  yesLabel,
  noLabel,
  pickerWords,
  locale,
  onChange,
}: {
  slot: number
  field: EvidenceFieldSpec
  original: string
  value: string
  keepLabel: string
  yesLabel: string
  noLabel: string
  pickerWords: ReturnType<typeof usePickerWords>
  locale: string
  onChange: (next: string) => void
}) {
  const changed = value.trim() !== ''
  const invalid = suggestionDraftInvalid(field, value)
  return (
    <>
      <span {...stylex.props(styles.rowName)}>
        {slot <= 9 && (
          <KbdGroup>
            <Kbd>⌥</Kbd>
            <Kbd>{slot}</Kbd>
          </KbdGroup>
        )}
        {field.label}
      </span>
      <span {...stylex.props(styles.rowTheirs, changed && styles.rowStruck)}>
        {original || '–'}
      </span>
      {field.type === 'choice' || field.type === 'boolean' ? (
        <span data-suggest-slot={slot} {...stylex.props(styles.suggestSeat)}>
          <Choice
            aria-label={field.label}
            xstyle={changed ? styles.suggestPickChanged : styles.suggestPickIdle}
            value={value === '' ? KEEP_THEIRS : value}
            options={[
              // keeping theirs is the first row, like an untouched text box
              { value: KEEP_THEIRS, label: keepLabel },
              ...(field.type === 'boolean'
                ? [
                    { value: 'true', label: yesLabel },
                    { value: 'false', label: noLabel },
                  ]
                : offeredOptions(field).map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))),
            ]}
            onChange={(next) => onChange(next === KEEP_THEIRS ? '' : next)}
          />
        </span>
      ) : field.type === 'date' ? (
        <span data-suggest-slot={slot} {...stylex.props(styles.suggestSeat)}>
          <DatePicker
            value={value === '' ? null : value}
            placeholder={keepLabel}
            clearLabel={pickerWords.clear}
            localeTag={locale}
            monthLabel={pickerWords.month}
            yearLabel={pickerWords.year}
            xstyle={changed ? styles.suggestPickChanged : styles.suggestPickIdle}
            onChange={(next) => onChange(next ?? '')}
          />
        </span>
      ) : (
        <Input
          type="text"
          aria-label={field.label}
          inputMode={
            field.type === 'integer' ? 'numeric' : field.type === 'decimal' ? 'decimal' : undefined
          }
          aria-invalid={invalid ? true : undefined}
          data-suggest-slot={slot}
          className={
            stylex.props(styles.suggestInput, changed ? styles.suggestChanged : styles.suggestIdle)
              .className
          }
          value={value}
          placeholder={keepLabel}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </>
  )
}
