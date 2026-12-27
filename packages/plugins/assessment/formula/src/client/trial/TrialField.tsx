import * as stylex from '@stylexjs/stylex'
import { useId, type ReactNode } from 'react'
import { noAutofill } from '@qualy/ui/autofill'
import { DatePicker } from '@qualy/ui/date-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { DATE_MAXIMUM, DATE_MINIMUM, kindOf, type DateSchema } from '@qualy/value-schema'
import type { FieldDraft } from '@qualy/web-value-form/model'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { useLocale } from '@qualy/web-i18n'
import { picksOf, type InputColumn } from '../examples/columns.ts'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { constraintRules } from '../words/constraint-words.ts'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import * as m from '#messages'

const LIT = `0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 55%, transparent)`
const GROUND = `color-mix(in oklab, ${tokens.foreground} 4.5%, transparent)`

const styles = stylex.create({
  field: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 12,
    marginInline: 14,
    paddingBlock: 9,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // what takes more room than there is beside a name has a line of its own
  // under it
  stacked: { gridTemplateColumns: 'minmax(0, 1fr)', rowGap: 8 },
  words: { minWidth: 0 },
  title: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '20px', [breakpoints.phone]: '24px' },
    fontWeight: 500,
  },
  piece: { width: 8, height: 8, flexShrink: 0, borderRadius: 2 },
  added: { backgroundColor: marks.settled },
  changed: { backgroundColor: tokens.foreground },
  key: {
    display: 'block',
    fontSize: { default: 11.5, [breakpoints.phone]: 13 },
    lineHeight: { default: '15px', [breakpoints.phone]: '18px' },
    overflowWrap: 'anywhere',
    color: tokens.mutedForeground,
  },
  note: {
    margin: 0,
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    lineHeight: { default: '18px', [breakpoints.phone]: '21px' },
    color: tokens.mutedForeground,
  },
  wrong: { color: tokens.danger },
  box: {
    boxSizing: 'border-box',
    width: { default: 96, [breakpoints.phone]: 112 },
    height: { default: 32, [breakpoints.phone]: 44 },
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: { default: 8, [breakpoints.phone]: 10 },
    backgroundColor: GROUND,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    fontWeight: 500,
    color: tokens.foreground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus': `0 0 0 2px ${tokens.focusRing}` },
    '::placeholder': {
      fontWeight: 400,
      color: `color-mix(in oklab, ${tokens.mutedForeground} 80%, transparent)`,
    },
  },
  number: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  whole: { width: '100%' },
  day: { width: { default: 148, [breakpoints.phone]: 168 } },
  pick: {
    boxSizing: 'border-box',
    width: 'auto',
    minWidth: { default: 96, [breakpoints.phone]: 112 },
    maxWidth: { default: 164, [breakpoints.phone]: 188 },
    height: { default: 32, [breakpoints.phone]: 44 },
    borderRadius: { default: 8, [breakpoints.phone]: 10 },
    backgroundColor: GROUND,
  },
  pickWhole: {
    width: '100%',
    maxWidth: '100%',
    height: 'auto',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    display: 'grid',
    alignItems: 'center',
  },
  either: { width: { default: 96, [breakpoints.phone]: 112 } },
  lit: { boxShadow: LIT },
  bad: {
    boxShadow: { default: `0 0 0 1.5px ${tokens.danger}`, ':focus': `0 0 0 2px ${tokens.danger}` },
  },
})

/** how wide words are, in the size they are written in: a letter takes about half of what a character does */
const widthOf = (words: string): number =>
  [...words].reduce((sum, one) => sum + (/[\u2e80-\uffef]/.test(one) ? 1 : 0.56), 0)

/** what a list beside a name shows of a choice without cutting it off */
const BESIDE = 9

export function TrialField({
  column,
  draft,
  onDraft,
  wrong,
  mark,
  lit,
  onLit,
  phone,
}: {
  readonly column: InputColumn
  readonly draft: FieldDraft | undefined
  readonly onDraft: (draft: FieldDraft) => void
  readonly wrong?: string | undefined
  readonly mark?: ParameterMark | undefined
  readonly lit: boolean
  readonly onLit?: ((name: string | null) => void) | undefined
  readonly phone: boolean
}) {
  const locale = useLocale()
  const picker = usePickerWords()
  const id = useId()
  const { schema, title, key, note } = column
  const kind = kindOf(schema)
  const said = draft === undefined ? '' : String(draft)
  const seat = [lit && styles.lit, wrong !== undefined && styles.bad]
  const picks = kind === 'choice' ? picksOf(schema, locale)! : []
  // by the longest there is, so that nothing moves as another one is picked
  const long = Math.max(0, ...picks.map(({ label }) => widthOf(label))) > BESIDE
  const control = ((): ReactNode => {
    if (kind === 'boolean') {
      return (
        <ToggleGroup
          shape="field"
          size={phone ? 'touch' : 'sm'}
          fill
          aria-label={title}
          value={said}
          onValueChange={(next) => onDraft(next === 'true')}
          xstyle={[styles.either, ...seat]}
        >
          {picksOf(schema, locale)!.map((one) => (
            <ToggleGroupItem key={one.value} value={one.value}>
              {one.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )
    }
    if (kind === 'choice') {
      return (
        <Select
          value={picks.some((one) => one.value === said) ? said : undefined}
          onValueChange={onDraft}
        >
          <SelectTrigger
            aria-label={title}
            quiet="cell"
            wraps={long}
            xstyle={[styles.pick, long && styles.pickWhole, ...seat]}
          >
            {/* what an option used to be called stays to be seen, and corrected */}
            <SelectValue placeholder={said === '' ? m.trial_pick() : said} />
          </SelectTrigger>
          <SelectContent>
            {picks.map((one) => (
              <SelectItem key={one.value} value={one.value}>
                {one.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }
    if (kind === 'date') {
      const date = schema as DateSchema
      return (
        <DatePicker
          aria-label={title}
          value={said === '' ? null : said}
          onChange={(day) => onDraft(day ?? '')}
          min={date[DATE_MINIMUM] ?? null}
          max={date[DATE_MAXIMUM] ?? null}
          placeholder={m.trial_pick()}
          localeTag={locale}
          monthLabel={picker.month}
          yearLabel={picker.year}
          {...(wrong === undefined ? {} : { 'aria-invalid': true as const })}
          xstyle={[styles.day, ...seat]}
        />
      )
    }
    const [range] = constraintRules(schema, locale, true)
    return (
      <input
        type="text"
        aria-labelledby={id}
        aria-invalid={wrong !== undefined || undefined}
        {...noAutofill}
        spellCheck={false}
        {...(kind === 'text' ? {} : { inputMode: kind === 'integer' ? 'numeric' : 'decimal' })}
        placeholder={range ?? ''}
        value={said}
        onChange={(event) => onDraft(event.target.value)}
        {...stylex.props(styles.box, kind === 'text' ? styles.whole : styles.number, ...seat)}
      />
    )
  })()
  return (
    <div
      data-testid="formula-trial-field"
      data-name={key}
      data-lit={lit || undefined}
      onPointerEnter={() => onLit?.(key)}
      onPointerLeave={() => onLit?.(null)}
      {...stylex.props(styles.field, (kind === 'text' || long) && styles.stacked)}
    >
      <div {...stylex.props(styles.words)}>
        <span id={id} {...stylex.props(styles.title)}>
          {title}
          {mark !== undefined && (
            <span
              aria-label={
                mark === 'added' ? m.review_parameterAdded() : m.review_parameterChanged()
              }
              data-mark={mark}
              {...stylex.props(styles.piece, styles[mark])}
            />
          )}
        </span>
        <span {...stylex.props(w.code, styles.key)}>{key}</span>
        {wrong !== undefined ? (
          <p role="alert" {...stylex.props(styles.note, styles.wrong)}>
            {wrong}
          </p>
        ) : (
          note !== undefined && <p {...stylex.props(styles.note)}>{note}</p>
        )}
      </div>
      {control}
    </div>
  )
}
