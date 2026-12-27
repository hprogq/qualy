import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Field } from '@qualy/ui/admin'
import { Checkbox } from '@qualy/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@qualy/ui/collapsible'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import type { AtomicKind } from '@qualy/value-schema'
import { ChevronRightIcon } from 'lucide-react'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { kindWords } from '../words/kind-words.ts'
import { OptionsEditor } from './OptionsEditor.tsx'
import type { FormField, ParameterForm } from './parameter-form.ts'
import * as m from '#messages'

// What one parameter is: its words, its name in the source, its kind, and
// whatever that kind can be held to.

export const KINDS: readonly AtomicKind[] = [
  'choice',
  'integer',
  'decimal',
  'boolean',
  'text',
  'date',
]

const styles = stylex.create({
  // two to a line where there is room for two
  seat: { containerType: 'inline-size', containerName: 'fields' },
  fields: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      '@container fields (max-width: 339.98px)': 'minmax(0, 1fr)',
    },
    columnGap: 10,
    rowGap: 14,
    alignItems: 'start',
  },
  whole: { gridColumn: '1 / -1' },
  code: { fontSize: 12.5 },
  check: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 },
  more: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12.5,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  moreGlyph: { transitionProperty: 'transform', transitionDuration: '120ms' },
  moreGlyphOpen: { transform: 'rotate(90deg)' },
  moreBody: { paddingTop: 10 },
})

/** the fields that are one line of text */
type Line = Exclude<keyof ParameterForm, 'kind' | 'options' | 'inMaterialRange'>

interface LineMore {
  readonly hint?: string
  readonly placeholder?: string
  readonly inputMode?: 'numeric' | 'decimal'
  readonly maxLength?: number
  readonly code?: boolean
  readonly required?: boolean
  readonly put?: (text: string) => void
}

interface FieldsProps {
  readonly form: ParameterForm
  readonly problemOf: (field: FormField) => string | undefined
  readonly disabled?: boolean
  readonly onChange: (next: ParameterForm) => void
}

/** a line of text and a day of the form, each under its name and over what is wrong with it */
const useFields = ({ form, problemOf, disabled = false, onChange }: FieldsProps) => {
  const locale = useLocale()
  const words = usePickerWords()
  const line = (field: Line, label: string, more: LineMore = {}) => (
    <Field
      key={field}
      label={label}
      error={problemOf(field)}
      {...(more.required === true ? { required: true } : {})}
      {...(more.hint === undefined ? {} : { hint: more.hint })}
    >
      {(id, control) => (
        <Input
          id={id}
          {...control}
          value={form[field]}
          disabled={disabled}
          {...(more.placeholder === undefined ? {} : { placeholder: more.placeholder })}
          {...(more.inputMode === undefined ? {} : { inputMode: more.inputMode })}
          {...(more.maxLength === undefined ? {} : { maxLength: more.maxLength })}
          {...(more.code === true
            ? { className: stylex.props(w.code, styles.code).className, spellCheck: false }
            : {})}
          onChange={(event) =>
            more.put === undefined
              ? onChange({ ...form, [field]: event.target.value })
              : more.put(event.target.value)
          }
        />
      )}
    </Field>
  )
  const day = (field: 'earliest' | 'latest', label: string) => (
    <Field key={field} label={label} error={problemOf(field)}>
      {(id) => (
        <DatePicker
          id={id}
          value={form[field] === '' ? null : form[field]}
          clearLabel={words.clear}
          localeTag={locale}
          monthLabel={words.month}
          yearLabel={words.year}
          disabled={disabled}
          onChange={(next) => onChange({ ...form, [field]: next ?? '' })}
        />
      )}
    </Field>
  )
  return { line, day }
}

export function ParameterFields({
  onName,
  ...props
}: FieldsProps & {
  /** its author names it themselves, and the name stops following the title */
  readonly onName: (name: string) => void
}) {
  const { form, disabled = false, onChange } = props
  const { line } = useFields(props)
  return (
    <div {...stylex.props(styles.seat)}>
      <div {...stylex.props(styles.fields)}>
        {line('title', m.parameter_title(), { required: true, maxLength: 255 })}
        {line('name', m.parameter_name(), {
          required: true,
          maxLength: 64,
          code: true,
          put: onName,
        })}
        <Field label={m.parameters_kind()}>
          {(id) => (
            <Select
              value={form.kind}
              disabled={disabled}
              onValueChange={(kind) => onChange({ ...form, kind: kind as AtomicKind })}
            >
              <SelectTrigger id={id} data-testid="parameter-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {kindWords(kind)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        {line('hint', m.field_description(), {
          maxLength: 2000,
          placeholder: m.parameter_hintPlaceholder(),
        })}
        <Accepted {...props} />
      </div>
    </div>
  )
}

/** what may be filled in, by itself: a parameter's place in the table asks for nothing else */
export function ParameterRules(props: FieldsProps) {
  return (
    <div {...stylex.props(styles.seat)}>
      <div {...stylex.props(styles.fields)}>
        <Accepted {...props} />
      </div>
    </div>
  )
}

/** what may be filled in, which is asked another way of every kind */
function Accepted(props: FieldsProps) {
  const { form, problemOf, disabled = false, onChange } = props
  const { line, day } = useFields(props)
  // the one setting most texts never need: folded until it holds something
  const [more, setMore] = useState(form.pattern !== '')
  const whole = stylex.props(styles.whole)
  switch (form.kind) {
    case 'choice':
      return (
        <div {...whole}>
          <OptionsEditor
            form={form}
            problemOf={problemOf}
            disabled={disabled}
            onChange={onChange}
          />
        </div>
      )
    case 'integer':
    case 'decimal': {
      const inputMode = form.kind === 'integer' ? 'numeric' : 'decimal'
      const any = { placeholder: m.constraint_none(), inputMode } as const
      return (
        <>
          {line('least', m.parameter_least(), any)}
          {line('most', m.parameter_most(), any)}
          {form.kind === 'decimal' &&
            line('places', m.parameter_places(), { inputMode: 'numeric', required: true })}
        </>
      )
    }
    case 'text':
      return (
        <>
          {line('shortest', m.parameter_shortest(), {
            placeholder: m.constraint_none(),
            inputMode: 'numeric',
          })}
          {line('longest', m.parameter_longest(), {
            placeholder: m.constraint_none(),
            inputMode: 'numeric',
          })}
          <div {...whole}>
            <Collapsible open={more || problemOf('pattern') !== undefined} onOpenChange={setMore}>
              <CollapsibleTrigger asChild>
                <button type="button" {...stylex.props(styles.more)}>
                  <ChevronRightIcon
                    size={12}
                    aria-hidden
                    {...stylex.props(styles.moreGlyph, more && styles.moreGlyphOpen)}
                  />
                  {m.parameter_more()}
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div {...stylex.props(styles.moreBody)}>
                  {line('pattern', m.parameter_pattern(), {
                    code: true,
                    placeholder: '^[A-Z]{2}-[0-9]{4}$',
                    hint: m.parameter_patternHint(),
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </>
      )
    case 'date':
      return (
        <>
          {day('earliest', m.parameter_earliest())}
          {day('latest', m.parameter_latest())}
          <label {...stylex.props(styles.check, styles.whole)}>
            <Checkbox
              checked={form.inMaterialRange}
              disabled={disabled}
              onCheckedChange={(next) => onChange({ ...form, inMaterialRange: next === true })}
            />
            {m.parameter_inMaterialRange()}
          </label>
        </>
      )
    case 'boolean':
      return null
  }
}
