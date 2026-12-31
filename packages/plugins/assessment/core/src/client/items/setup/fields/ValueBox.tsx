import { type FocusEvent } from 'react'
import * as stylex from '@stylexjs/stylex'
import { type AtomicSchema, choiceLabel, type ChoiceSchema, kindOf } from '@qualy/value-schema'
import { draftFromValue, type FieldDraft as ValueDraft } from '@qualy/web-value-form/model'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { noAutofill } from '@qualy/ui/autofill'
import { DatePicker } from '@qualy/ui/date-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { EditorProblem } from '../../editor/draft/problem.ts'
import { own } from '../../editor/draft/shape.ts'
import type { Question } from '../../editor/use-question.ts'
import { problemWords } from '../../editor/words.ts'
import { setupPage } from '../shape.stylex.ts'
import * as m from '#messages'

// The value of a parameter that is the same for every claim, written at the
// end of its row: a number, words, a day, one of a few, yes or no.

const styles = stylex.create({
  box: {
    boxSizing: 'border-box',
    width: { default: 96, [setupPage.snug]: 78, [setupPage.tight]: 66, [setupPage.single]: 112 },
    height: 36,
    flexShrink: 0,
    paddingInline: { default: 12, [setupPage.tight]: 9 },
    borderWidth: 0,
    borderRadius: 9,
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 600,
    textAlign: 'end',
    textOverflow: 'ellipsis',
    fontVariantNumeric: 'tabular-nums',
    color: 'inherit',
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 5%, transparent)`,
      ':hover:not(:disabled)': `color-mix(in oklab, ${tokens.foreground} 8%, transparent)`,
      ':focus': tokens.surface,
    },
    boxShadow: { default: 'none', ':focus': `0 0 0 1.5px ${tokens.foreground}` },
    transitionProperty: 'background-color, box-shadow',
    transitionDuration: '150ms',
    '::placeholder': {
      fontSize: 13,
      fontWeight: 400,
      color: tokens.mutedForeground,
      opacity: 1,
    },
  },
  dense: {
    width: { default: 76, [setupPage.snug]: 66, [setupPage.tight]: 62, [setupPage.single]: 112 },
    height: { default: 27, [setupPage.single]: 36 },
    fontSize: { default: 14, [setupPage.single]: 15 },
  },
  large: { width: '100%', height: 48, fontSize: 18, textAlign: 'start' },
  words: { fontWeight: 500, fontSize: 14, textAlign: 'start' },
  // it waits for a value, once somebody has tried to go on without
  due: {
    boxShadow: {
      default: `inset 0 0 0 1.5px ${marks.due}`,
      ':focus': `0 0 0 1.5px ${tokens.foreground}`,
    },
  },
  wrong: {
    color: tokens.danger,
    boxShadow: {
      default: `inset 0 0 0 1.5px ${tokens.danger}`,
      ':focus': `0 0 0 1.5px ${tokens.danger}`,
    },
  },
  seat: {
    width: { default: 112, [setupPage.snug]: 98, [setupPage.tight]: 90, [setupPage.single]: 150 },
    flexShrink: 0,
  },
  seatDense: { height: { default: 27, [setupPage.single]: 36 } },
  seatLarge: { width: '100%' },
  picked: { minHeight: 27, height: '100%' },
  tall: { minHeight: 36 },
  largePicked: { minHeight: 48, height: 48, fontSize: 16 },
})

/** a number as it is typed: a sign, digits, a point */
const NUMBER = /^-?\d*\.?\d*$/

export function ValueBox({
  question,
  parameter,
  name,
  schema,
  problem,
  attempted,
  size = 'row',
}: {
  question: Question
  parameter: string
  name: string
  schema: AtomicSchema
  problem: EditorProblem | undefined
  /** a save was tried: what is only missing is marked as well */
  attempted: boolean
  size?: 'row' | 'dense' | 'large'
}) {
  const picker = usePickerWords()
  const { draft, locale, onConstant } = question
  const binding =
    draft.scoring.method === 'calculated' ? own(draft.scoring.bindings, parameter) : undefined
  const typed: ValueDraft | undefined =
    binding?.kind === 'constant'
      ? (binding.draft ?? draftFromValue(schema, binding.value))
      : undefined
  const wrong = problem?.tone === 'error'
  const due = !wrong && problem !== undefined && attempted
  const says = problem === undefined ? undefined : problemWords(problem)
  const label = m.setup_valueOf({ name })
  const kind = kindOf(schema)
  const put = (value: ValueDraft) => onConstant(parameter, value)
  const sized = size === 'dense' ? styles.dense : size === 'large' ? styles.large : null
  if (kind === 'choice' || kind === 'boolean') {
    const choice = schema as ChoiceSchema
    const options =
      kind === 'boolean'
        ? [
            { value: 'true', label: m.items_yes() },
            { value: 'false', label: m.items_no() },
          ]
        : choice.enum.map((value) => ({ value, label: choiceLabel(choice, value, locale) }))
    return (
      <span
        title={says}
        {...stylex.props(
          styles.seat,
          size === 'dense' && styles.seatDense,
          size === 'large' && styles.seatLarge,
        )}
      >
        <Select
          value={typed === undefined || typed === '' ? undefined : String(typed)}
          onValueChange={(next) => put(kind === 'boolean' ? next === 'true' : next)}
        >
          <SelectTrigger
            size="sm"
            aria-label={label}
            aria-invalid={wrong || due || undefined}
            xstyle={
              size === 'large' ? styles.largePicked : size === 'dense' ? styles.picked : styles.tall
            }
          >
            <SelectValue placeholder={m.setup_choose()} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </span>
    )
  }
  if (kind === 'date') {
    return (
      <span title={says} {...stylex.props(styles.seat, size === 'large' && styles.seatLarge)}>
        <DatePicker
          aria-label={label}
          aria-invalid={wrong || due || undefined}
          value={typeof typed === 'string' && typed !== '' ? typed : null}
          placeholder={m.setup_choose()}
          clearLabel={picker.clear}
          localeTag={locale}
          monthLabel={picker.month}
          yearLabel={picker.year}
          onChange={(next) => put(next ?? '')}
        />
      </span>
    )
  }
  return (
    <input
      type="text"
      inputMode={kind === 'integer' ? 'numeric' : kind === 'decimal' ? 'decimal' : undefined}
      {...noAutofill}
      data-testid="parameter-value"
      data-parameter={parameter}
      aria-label={label}
      aria-invalid={wrong || due || undefined}
      title={says}
      placeholder={m.setup_fillIn()}
      value={typed === undefined ? '' : String(typed)}
      onFocus={(event: FocusEvent<HTMLInputElement>) => event.currentTarget.select()}
      onChange={(event) => {
        const { value } = event.currentTarget
        if (kind === 'text' || NUMBER.test(value)) put(value)
      }}
      {...stylex.props(
        styles.box,
        kind === 'text' && styles.words,
        sized,
        due && styles.due,
        wrong && styles.wrong,
      )}
    />
  )
}
