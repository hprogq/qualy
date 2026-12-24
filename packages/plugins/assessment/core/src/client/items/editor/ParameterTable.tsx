import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import {
  choiceLabel,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
} from '@qualy/value-schema'
import { draftFromValue, type FieldDraft as ValueDraft } from '@qualy/web-value-form/model'
import { Button } from '@qualy/ui/button'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { Choice } from '../Choice.tsx'
import { tableIn } from '../table/scoring.ts'
import { EmptyRow, PendingMark, ProblemLine, TakesCell } from './Rows.tsx'
import { form } from './form.stylex.ts'
import {
  admittedSchemaOf,
  parameterDescription,
  parameterSchemaOf,
  parameterTitle,
} from './draft/schema.ts'
import type { Contract, RecognitionDraft } from './draft/shape.ts'
import type { EditorProblem } from './draft/problem.ts'
import { type Question } from './use-question.ts'
import { kindWords, linkVerdictOf, problemWords, takesOf, type LinkVerdict } from './words.ts'
import * as m from '#messages'

// What the scoring works from: one row for each value it takes, be it a
// formula's parameter or a condition of a score table.
//
// A row answers the three questions there are about a value in one line -
// what it is, who says it, and what they start from. A value a reviewer
// determines may start from what the participant filed; one fixed here is
// typed here; one taken straight from the form names the field. The
// determination and the parameter it feeds are one thing to whoever sets
// this up, so they are one row, and what only a determination has - the
// name a reviewer sees, a narrower range - is a press away.

const styles = stylex.create({
  grid: {
    display: 'grid',
    minWidth: 0,
    gridTemplateColumns: {
      default: 'minmax(0, 1.15fr) 116px minmax(0, 1.4fr)',
      [form.narrow]: 'minmax(0, 1fr) 116px',
    },
    columnGap: 12,
    rowGap: 6,
    paddingInline: 14,
  },
  // every value is fixed: nothing to choose between, so no column for it
  gridFixed: {
    gridTemplateColumns: {
      default: 'minmax(0, 1.15fr) minmax(0, 1.4fr)',
      [form.narrow]: 'minmax(0, 1fr)',
    },
  },
  head: {
    height: 30,
    alignItems: 'center',
    fontSize: 12,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  headWide: { display: { default: 'block', [form.narrow]: 'none' } },
  row: {
    alignItems: 'start',
    paddingBlock: 8,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  table: {
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  what: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 3, paddingTop: 7 },
  name: { fontSize: 13, fontWeight: 500, lineHeight: '20px', overflowWrap: 'anywhere' },
  described: {
    fontSize: 12,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  source: { width: '100%', height: 34 },
  value: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 4,
    gridColumn: { default: null, [form.narrow]: '1 / -1' },
  },
  valueLine: { display: 'flex', minWidth: 0, minHeight: 34, alignItems: 'center', gap: 8 },
  // the word before a field's name, which says what that field is for
  lead: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  seat: { display: 'flex', minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  control: { width: '100%', height: 34 },
  // a number is a few digits, and a box as wide as a sentence says otherwise
  amount: { width: { default: 168, [form.narrow]: '100%' }, height: 34 },
  figure: { fontVariantNumeric: 'tabular-nums' },
  bad: { borderRadius: tokens.radiusMd, boxShadow: `0 0 0 1px ${tokens.danger}` },
  note: { fontSize: 12, lineHeight: 1.5, color: tokens.mutedForeground },
  lines: { paddingInline: 14, paddingBlock: 8 },
  icon: { width: 14, height: 14 },
})

/** what stands for "starts from nothing" and "a new field" among a form's own fields */
const NOTHING = ':none'
const FRESH = ':new'

export function ParameterTable({ question, contract }: { question: Question; contract: Contract }) {
  const locale = useLocale()
  const { draft, problems } = question
  if (draft.scoring.method !== 'calculated') return null
  const { bindings, recognitions } = draft.scoring
  const fixedOnly = draft.mode === 'automatic'
  const direct = draft.mode === 'direct'
  const parameters = inputOrder(contract.inputSchema)
  const table = tableIn(draft.scoring)
  const separator = m.items_listSeparator()
  // a fault of the list as a whole, rather than of one of its rows
  const loose = problems.filter(
    (one) =>
      (one.block === 'parameters' || one.block === 'recognitions') &&
      one.entity === undefined &&
      one.tone === 'error',
  )
  return (
    <div {...stylex.props(styles.table)} data-testid="scoring-parameters" data-block="parameters">
      <div aria-hidden {...stylex.props(styles.grid, fixedOnly && styles.gridFixed, styles.head)}>
        <span>{(table === null ? m.items_columnParameter : m.items_columnCondition)()}</span>
        {!fixedOnly && <span>{m.items_columnSource()}</span>}
        <span {...stylex.props(styles.headWide)}>
          {(fixedOnly ? m.items_columnValue : m.items_columnContent)()}
        </span>
      </div>
      {parameters.length === 0 && <EmptyRow>{m.items_parametersNone()}</EmptyRow>}
      {parameters.map((parameter) => {
        const schema = parameterSchemaOf(contract, parameter)!
        const binding = bindings[parameter]
        const handle = binding?.kind === 'recognition' ? binding.handle : undefined
        const recognition = handle === undefined ? undefined : recognitions[handle]
        const admitted = recognition === undefined ? schema : admittedSchemaOf(recognition, schema)
        // a choice narrowed says how far, as kept over offered: the names
        // may be cut short, the count never is
        const offered = kindOf(schema) === 'choice' ? (schema as ChoiceSchema).enum.length : 0
        const kept = kindOf(admitted) === 'choice' ? (admitted as ChoiceSchema).enum.length : 0
        const title = parameterTitle(contract, parameter, locale)
        const description = parameterDescription(contract, parameter, locale)
        const problem = problems.find(
          (one) =>
            (one.entity?.kind === 'parameter' && one.entity.parameter === parameter) ||
            (one.entity?.kind === 'recognition' && one.entity.handle === handle),
        )
        return (
          <div
            key={parameter}
            {...stylex.props(styles.grid, fixedOnly && styles.gridFixed, styles.row)}
            data-testid="parameter-row"
            data-parameter-row={parameter}
            data-source={binding === undefined ? 'unset' : binding.kind}
            data-handle={handle}
            data-linked={recognition === undefined ? undefined : recognition.fieldId !== null}
            data-problem={problem?.code}
          >
            <div {...stylex.props(styles.what)}>
              <span {...stylex.props(styles.name)}>{title}</span>
              {description !== '' && (
                <span {...stylex.props(styles.described)} data-testid="row-description">
                  {description}
                </span>
              )}
              {/* what a table's condition may be stands in the table right above */}
              {(table === null || kept < offered) && (
                <TakesCell
                  kind={kindWords(admitted)}
                  separator={separator}
                  {...takesOf(admitted, locale)}
                  count={
                    offered > 0 && kept < offered
                      ? m.items_narrowedCount({ kept, total: offered })
                      : undefined
                  }
                />
              )}
            </div>
            {!fixedOnly && (
              <Source
                title={title}
                direct={direct}
                source={
                  binding === undefined
                    ? ''
                    : binding.kind === 'constant'
                      ? 'constant'
                      : direct
                        ? 'filed'
                        : 'recognition'
                }
                invalid={problem?.tone === 'error' && !problem.code.startsWith('constant-')}
                onSource={(next) => question.onSource(parameter, next)}
              />
            )}
            <div {...stylex.props(styles.value)}>
              {binding?.kind === 'constant' && (
                <div {...stylex.props(styles.valueLine)}>
                  <ConstantValue
                    title={title}
                    schema={schema}
                    typed={binding.draft ?? draftFromValue(schema, binding.value)}
                    invalid={problem?.tone === 'error' && problem.code.startsWith('constant-')}
                    locale={locale}
                    onChange={(next) => question.onConstant(parameter, next)}
                  />
                </div>
              )}
              {handle !== undefined && recognition !== undefined && (
                <Determined
                  question={question}
                  title={title}
                  handle={handle}
                  recognition={recognition}
                  admitted={admitted}
                  direct={direct}
                  invalid={problem?.tone === 'error'}
                />
              )}
              {problem !== undefined &&
                (problem.tone === 'error' ? (
                  <ProblemLine testId="parameter-problem" code={problem.code}>
                    {problemWords(problem)}
                  </ProblemLine>
                ) : (
                  <Waiting problem={problem} />
                ))}
            </div>
          </div>
        )
      })}
      {loose.length > 0 && (
        <div {...stylex.props(styles.lines)}>
          {loose.map((one) => (
            <ProblemLine
              key={`${one.code}:${one.reason ?? ''}`}
              testId="block-problem"
              block={one.block}
              code={one.code}
            >
              {problemWords(one)}
            </ProblemLine>
          ))}
        </div>
      )}
    </div>
  )
}

/** a row that only waits is not tinted: these amber words are the whole of it */
function Waiting({ problem }: { problem: EditorProblem }) {
  return (
    <div {...stylex.props(styles.valueLine)}>
      <PendingMark testId="parameter-pending">
        {problem.code === 'parameter-unset' ? m.items_sourceUnset() : problemWords(problem)}
      </PendingMark>
    </div>
  )
}

/** who says the value: a reviewer, the form itself, or whoever sets this up */
function Source({
  title,
  direct,
  source,
  invalid,
  onSource,
}: {
  title: string
  direct: boolean
  source: '' | 'recognition' | 'filed' | 'constant'
  invalid: boolean
  onSource: (next: 'recognition' | 'constant' | 'filed') => void
}) {
  return (
    <Choice
      aria-label={m.items_sourceOf({ name: title })}
      value={source}
      placeholder={m.items_mappingPick()}
      invalid={invalid}
      xstyle={styles.source}
      options={[
        direct
          ? { value: 'filed', label: m.items_sourceFiled() }
          : { value: 'recognition', label: m.items_sourceRecognition() },
        { value: 'constant', label: m.items_sourceConstant() },
      ]}
      onChange={(next) => onSource(next as 'recognition' | 'constant' | 'filed')}
    />
  )
}

/** a value somebody determines, and the field of the form they start from */
function Determined({
  question,
  title,
  handle,
  recognition,
  admitted,
  direct,
  invalid,
}: {
  question: Question
  title: string
  handle: string
  recognition: RecognitionDraft
  admitted: AtomicSchema
  direct: boolean
  invalid: boolean
}) {
  const locale = useLocale()
  const { draft, contract } = question
  const field = draft.fields.find((one) => one.id === recognition.fieldId)
  const named = (label: string) => (label.trim() === '' ? m.items_fieldUnnamed() : label)
  const verdicts = new Map<string, LinkVerdict>(
    draft.fields.map((one) => [
      one.id,
      linkVerdictOf(draft, contract, admitted, one, () => '', locale),
    ]),
  )
  const options = [
    // straight from the form there is no starting from nothing
    ...(direct && field !== undefined ? [] : [{ value: NOTHING, label: m.items_prefillNone() }]),
    ...draft.fields.flatMap((one) => {
      if (one.id === field?.id) return [{ value: one.id, label: named(one.label) }]
      const verdict = verdicts.get(one.id)!
      if (verdict.kind === 'fits') return [{ value: one.id, label: named(one.label) }]
      return [
        {
          value: one.id,
          label: named(one.label),
          disabled: verdict.kind !== 'differs',
          description: (verdict.kind === 'differs'
            ? m.items_linkDiffers
            : verdict.kind === 'taken'
              ? m.items_linkTaken
              : m.items_linkKindMismatch)(),
        },
      ]
    }),
    { value: FRESH, label: m.items_newField() },
  ]
  // the words a reviewer reads, where they are not the scoring's own; one
  // with no words of its own yet is called what its condition will be
  const renamed =
    !direct &&
    recognition.label.trim() !== title.trim() &&
    !(recognition.label.trim() === '' && tableIn(draft.scoring) !== null)
  return (
    <>
      <div {...stylex.props(styles.valueLine)}>
        <span {...stylex.props(styles.lead)}>
          {(direct ? m.items_takenFrom : m.items_prefilledFrom)()}
        </span>
        <span {...stylex.props(styles.seat)}>
          <Choice
            aria-label={m.items_prefillOf({ name: title })}
            value={field?.id ?? NOTHING}
            invalid={invalid}
            xstyle={styles.control}
            options={options}
            onChange={(next) => {
              if (next === FRESH) question.linkNewField(handle)
              else if (next === NOTHING) question.unlink(handle)
              else question.linkExisting(handle, next, verdicts.get(next)!)
            }}
          />
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.items_recognitionOpen({ name: named(recognition.label) })}
          data-testid="recognition-open"
          onClick={() =>
            direct && field !== undefined
              ? question.setSheet({ kind: 'field', key: field.key })
              : question.setSheet({ kind: 'recognition', handle })
          }
        >
          <ChevronRightIcon aria-hidden {...stylex.props(styles.icon)} />
        </Button>
      </div>
      {renamed && (
        <span {...stylex.props(styles.note)} data-testid="recognition-name">
          {recognition.label.trim() === ''
            ? m.items_fieldUnnamed()
            : m.items_determinedAs({ name: recognition.label })}
        </span>
      )}
    </>
  )
}

/** the fixed value itself: a number, a choice, a date, words, or yes and no */
function ConstantValue({
  title,
  schema,
  typed,
  invalid,
  locale,
  onChange,
}: {
  title: string
  schema: AtomicSchema
  typed: ValueDraft | undefined
  invalid: boolean
  locale: string
  onChange: (draft: ValueDraft) => void
}) {
  const words = usePickerWords()
  const kind = kindOf(schema)
  if (kind === 'boolean') {
    return (
      <span data-testid="parameter-value" {...stylex.props(invalid && styles.bad)}>
        <ToggleGroup
          aria-label={title}
          value={typed === true ? 'yes' : typed === false ? 'no' : ''}
          onValueChange={(next) => onChange(next === 'yes')}
        >
          <ToggleGroupItem value="yes">{m.items_yes()}</ToggleGroupItem>
          <ToggleGroupItem value="no">{m.items_no()}</ToggleGroupItem>
        </ToggleGroup>
      </span>
    )
  }
  if (kind === 'choice') {
    const choice = schema as ChoiceSchema
    return (
      <span {...stylex.props(styles.seat)} data-testid="parameter-value">
        <Choice
          aria-label={title}
          value={typeof typed === 'string' ? typed : ''}
          placeholder={words.unanswered}
          invalid={invalid}
          xstyle={styles.control}
          options={choice.enum.map((value) => ({
            value,
            label: choiceLabel(choice, value, locale),
          }))}
          onChange={(next) => onChange(next)}
        />
      </span>
    )
  }
  if (kind === 'date') {
    return (
      <span {...stylex.props(styles.seat, invalid && styles.bad)} data-testid="parameter-value">
        <DatePicker
          aria-label={title}
          value={typeof typed === 'string' && typed !== '' ? typed : null}
          placeholder={words.unanswered}
          clearLabel={words.clear}
          localeTag={locale}
          monthLabel={words.month}
          yearLabel={words.year}
          onChange={(next) => onChange(next ?? '')}
        />
      </span>
    )
  }
  return (
    <span {...stylex.props(styles.seat)} data-testid="parameter-value">
      <Input
        aria-label={title}
        aria-invalid={invalid || undefined}
        wrapperXstyle={kind === 'text' ? styles.control : styles.amount}
        className={stylex.props(kind === 'text' ? null : styles.figure).className}
        value={typeof typed === 'string' ? typed : typed === undefined ? '' : String(typed)}
        inputMode={kind === 'integer' ? 'numeric' : kind === 'decimal' ? 'decimal' : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </span>
  )
}
