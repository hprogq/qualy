import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { FolioRise } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import {
  LOOKUP_REF,
  optionsMost,
  TABLE_AXES_MOST,
  type ScoreTable,
} from '../../../scoring/score-table.ts'
import type { CalculatorEditorContext } from '../../../surfaces.ts'
import { Form, FormFoot, Labelled, Line, SmallKey } from '../setup/fields/forms/parts.tsx'
import {
  labelled,
  priced,
  sameTable,
  tidy,
  titled,
  withCondition,
  withOptions,
  withoutCondition,
  withoutOption,
} from './edits.ts'
import { amountIn } from './paste.ts'
import { cellAt, nameCell } from './places.ts'
import { marksOn } from './scoring.ts'
import * as m from '#messages'

// The table a question is scored by, in the hand: what it goes by on a line
// to each condition, and the amounts one under another, a group to every
// option of the first of them. Nothing is moved sideways to be read.

const styles = stylex.create({
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 62,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    paddingInline: 0,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 600, overflowWrap: 'anywhere' },
  unnamed: { color: tokens.mutedForeground },
  says: {
    display: 'block',
    overflow: 'hidden',
    fontSize: 14,
    lineHeight: '20px',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
  goes: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
  adds: {
    display: 'flex',
    width: '100%',
    height: 56,
    alignItems: 'center',
    gap: 10,
    padding: 0,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 16,
    fontWeight: 600,
    color: 'inherit',
    backgroundColor: 'transparent',
  },
  sign: { width: 18, height: 18 },
  group: {
    margin: 0,
    paddingBlockStart: 20,
    fontSize: 16,
    lineHeight: '26px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  amount: {
    display: 'flex',
    minHeight: 58,
    alignItems: 'center',
    gap: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 16,
  },
  amountName: { minWidth: 0, flexGrow: 1, overflowWrap: 'anywhere' },
  box: {
    boxSizing: 'border-box',
    width: 98,
    height: 44,
    flexShrink: 0,
    paddingInline: 13,
    borderWidth: 0,
    borderRadius: 11,
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: 16,
    fontWeight: 600,
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
    color: 'inherit',
    backgroundColor: tokens.surfaceMuted,
    boxShadow: { default: 'none', ':focus': `inset 0 0 0 1.5px ${tokens.foreground}` },
    '::placeholder': { fontWeight: 400, color: tokens.mutedForeground },
  },
  wrong: { boxShadow: `inset 0 0 0 1.5px ${tokens.danger}` },
  unit: { flexShrink: 0, color: tokens.mutedForeground },
  options: { display: 'grid', gap: 8 },
  option: { display: 'flex', alignItems: 'center', gap: 4 },
  optionBox: { minWidth: 0, flexGrow: 1 },
  drop: {
    display: 'grid',
    width: 44,
    height: 44,
    flexShrink: 0,
    placeItems: 'center',
    marginInlineEnd: `calc(4px - ${layout.pageGutter})`,
    borderWidth: 0,
    color: tokens.mutedForeground,
    backgroundColor: 'transparent',
    opacity: { default: 1, ':disabled': 0.35 },
  },
  small: { width: 15, height: 15 },
})

/** never without an option of a condition to write */
const withRoom = (table: ScoreTable): ScoreTable =>
  table.axes.reduce(
    (now, axis, at) => (axis.options.length > 0 ? now : withOptions(now, at, 0, 1)),
    table,
  )

export function TableHand({
  table,
  context,
}: {
  table: ScoreTable
  context: CalculatorEditorContext
}) {
  const { disabled, standing, part, onChange, owes } = context
  const unit = m.items_fixedValueUnit()
  // An option nobody has named yet stands here only: what is kept is the
  // table without it. One that says something else came from outside.
  const [kept, setKept] = useState(() => withRoom(table))
  const paper = sameTable(tidy(kept), tidy(table)) ? kept : withRoom(table)
  const [opened, setOpened] = useState<number | null>(null)
  const shown = useLingering(opened)
  const marks = useMemo(() => marksOn(paper), [paper])
  const put = (next: ScoreTable) => {
    setKept(next)
    const said = tidy(next)
    if (!sameTable(said, tidy(table))) onChange({ ref: LOOKUP_REF, config: said })
  }
  const [rows, columns] = paper.axes
  const called = (label: string) => label.trim() || m.setup_optionUnnamed()
  const conditionOf = (at: number) => paper.axes[at]!.title.trim() || m.items_conditionUnnamed()
  const amountLine = (
    row: number,
    column: number,
    name: string,
    unnamed: boolean,
    whole: string,
  ) => {
    const amount = paper.amounts[row]![column]!
    const mark = marks.get(cellAt(row, column))
    return (
      <label key={`${String(row)} ${String(column)}`} {...stylex.props(styles.amount)}>
        <span {...stylex.props(styles.amountName, unnamed && styles.unnamed)}>{name}</span>
        <input
          type="text"
          inputMode="decimal"
          {...noAutofill}
          data-testid="table-amount"
          data-wanting={mark?.code}
          aria-label={m.items_tableAmountOf({ names: whole })}
          aria-invalid={mark?.tone === 'error' || undefined}
          readOnly={disabled}
          placeholder={m.setup_fillIn()}
          value={amount}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => put(priced(paper, row, column, event.target.value))}
          onBlur={() => {
            const plain = amountIn(amount, unit)
            if (plain !== null && plain !== amount) put(priced(paper, row, column, plain))
          }}
          {...stylex.props(styles.box, mark?.tone === 'error' && styles.wrong)}
        />
        <span {...stylex.props(styles.unit)}>{unit}</span>
      </label>
    )
  }
  const body = (
    <div data-testid="score-table">
      {paper.axes.map((axis, at) => {
        const labels = axis.options.map(({ label }) => label.trim()).filter((label) => label !== '')
        return (
          <button
            key={axis.key}
            type="button"
            aria-haspopup="dialog"
            data-testid="table-condition"
            onClick={() => setOpened(at)}
            {...stylex.props(styles.line)}
          >
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name, axis.title.trim() === '' && styles.unnamed)}>
                {conditionOf(at)}
              </span>
              <span {...stylex.props(styles.says, labels.length === 0 && styles.due)}>
                {labels.length === 0 ? m.setup_optionsNone() : labels.join(m.items_listSeparator())}
              </span>
            </span>
            <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
          </button>
        )
      })}
      {!disabled && paper.axes.length < TABLE_AXES_MOST && (
        <button
          type="button"
          data-testid="score-table-add-condition"
          onClick={() => {
            put(withCondition(paper, 1))
            setOpened(1)
          }}
          {...stylex.props(styles.adds)}
        >
          <PlusIcon aria-hidden {...stylex.props(styles.sign)} />
          {m.setup_addCondition()}
        </button>
      )}
      {rows!.options.map((option, row) => {
        const name = called(option.label)
        const unnamed = option.label.trim() === ''
        if (columns === undefined) return amountLine(row, 0, name, unnamed, name)
        return (
          <section key={option.value}>
            <h3 {...stylex.props(styles.group, unnamed && styles.unnamed)}>{name}</h3>
            {columns.options.map(({ label }, column) =>
              amountLine(
                row,
                column,
                called(label),
                label.trim() === '',
                [name, called(label)].join(m.items_listSeparator()),
              ),
            )}
          </section>
        )
      })}
    </div>
  )
  const axis = shown === null ? undefined : paper.axes[shown]
  /** claims were determined by it already, and it cannot go from under them */
  const held = axis === undefined ? [] : (standing?.[axis.key] ?? [])
  const sheet = axis !== undefined && shown !== null && (
    <FolioRise
      short
      open={opened !== null}
      title={conditionOf(shown)}
      onClose={() => setOpened(null)}
    >
      <Form testId="table-condition-form">
        <Labelled name={m.items_tableConditionPlaceholder()} single>
          <Line
            value={axis.title}
            most={100}
            hint={m.setup_conditionHint()}
            first={axis.title === ''}
            onChange={(title) => put(titled(paper, shown, title))}
          />
        </Labelled>
        <Labelled name={m.items_options()}>
          <div {...stylex.props(styles.options)}>
            {axis.options.map((option, at) => (
              <div key={option.value} {...stylex.props(styles.option)}>
                <span
                  data-wanting={marks.get(nameCell(shown, at))?.code}
                  {...stylex.props(styles.optionBox)}
                >
                  <Line
                    value={option.label}
                    most={100}
                    label={m.setup_optionAt({ no: at + 1 })}
                    hint={m.items_tableOptionPlaceholder()}
                    onChange={(label) => put(labelled(paper, shown, at, label))}
                  />
                </span>
                {!disabled && axis.options.length > 1 && (
                  <button
                    type="button"
                    aria-label={m.setup_optionDrop({ name: called(option.label) })}
                    title={held.includes(option.value) ? m.items_tableOptionHeld() : undefined}
                    disabled={held.includes(option.value)}
                    onClick={() => put(withoutOption(paper, shown, at))}
                    {...stylex.props(styles.drop)}
                  >
                    <XIcon aria-hidden size={18} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </Labelled>
        {!disabled && (
          <FormFoot>
            <SmallKey
              disabled={axis.options.length >= optionsMost(shown)}
              onClick={() => put(withOptions(paper, shown, axis.options.length))}
            >
              <PlusIcon aria-hidden {...stylex.props(styles.small)} />
              {m.items_choiceAdd()}
            </SmallKey>
            {paper.axes.length > 1 && (
              <SmallKey
                danger
                disabled={held.length > 0}
                onClick={() => {
                  setOpened(null)
                  put(withoutCondition(paper, shown))
                }}
              >
                <Trash2Icon aria-hidden {...stylex.props(styles.small)} />
                {m.items_tableRemoveCondition()}
              </SmallKey>
            )}
          </FormFoot>
        )}
      </Form>
    </FolioRise>
  )
  return part({
    name: m.items_calculatorTable(),
    owes,
    children: (
      <>
        {body}
        {sheet}
      </>
    ),
  })
}
