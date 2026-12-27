import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { noAutofill } from '@qualy/ui/autofill'
import { Button } from '@qualy/ui/button'
import { FolioRise } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { useLocale } from '@qualy/web-i18n'
import { draftsFromStored, type FieldDraft } from '@qualy/web-value-form/model'
import { exampleName, type DraftExample } from '../draft/content.ts'
import { columnsOf, EXPECTED, NAME } from '../examples/columns.ts'
import { writtenIn } from '../examples/edits.ts'
import { cellProblems, expectedProblem } from '../examples/example-problems.ts'
import { ExampleMark } from '../examples/ExampleMark.tsx'
import { amountOf, type Tried } from '../language/use-outcomes.ts'
import { TrialField } from '../trial/TrialField.tsx'
import { amountTyped, amountWords } from '../words/amount-words.ts'
import { outcomeWords } from '../words/report-words.ts'
import * as m from '#messages'

// One example whole, up from the foot of the phone: what it is called, what it
// says of every parameter, what it should come to and what it does.

const styles = stylex.create({
  body: { display: 'flex', flexDirection: 'column', gap: 14 },
  card: {
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px color-mix(in oklab, ${tokens.foreground} 7%, transparent), 0 1px 3px oklch(0 0 0 / 0.045)`,
  },
  named: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    alignItems: 'center',
    gap: 16,
    paddingBlock: 6,
    paddingInline: 14,
  },
  label: { fontWeight: 500 },
  box: {
    boxSizing: 'border-box',
    width: '100%',
    height: 44,
    paddingInline: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    textAlign: 'end',
    color: 'inherit',
    outline: 'none',
    '::placeholder': { color: tokens.mutedForeground },
  },
  ruled: { borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: tokens.divider },
  wrong: { color: tokens.danger },
  note: { gridColumn: '1 / -1', margin: 0, fontSize: 14, lineHeight: '21px', color: tokens.danger },
  came: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  said: { fontSize: 14, lineHeight: '21px', fontWeight: 400, textAlign: 'end' },
  keys: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 },
  key: {
    height: 44,
    borderRadius: 10,
    fontSize: 15,
    gridColumn: { default: null, ':first-child:nth-last-child(odd)': '1 / -1' },
  },
  remove: { color: tokens.danger },
})

export interface ExampleActs {
  readonly onAdopt?: (() => void) | undefined
  readonly onTry?: (() => void) | undefined
  readonly onCopy?: (() => void) | undefined
  readonly onRemove?: (() => void) | undefined
}

export function ExampleSheet({
  open,
  parameters,
  example,
  index,
  tried,
  writable,
  acts,
  onChange,
  onClose,
}: {
  readonly open: boolean
  readonly parameters: NormalizedInputSchema
  readonly example: DraftExample | null
  readonly index: number
  readonly tried: Tried | undefined
  readonly writable: boolean
  readonly acts: ExampleActs
  readonly onChange: (next: DraftExample) => void
  readonly onClose: () => void
}) {
  return (
    <FolioRise
      open={open && example !== null}
      title={example === null ? m.editor_tests() : exampleName(example, index)}
      short
      cards
      onClose={onClose}
      foot={example === null || keysOf(acts).length === 0 ? null : <ExampleKeys acts={acts} />}
    >
      {example !== null && (
        <ExampleForm
          key={example.key}
          parameters={parameters}
          example={example}
          index={index}
          tried={tried}
          writable={writable}
          onChange={onChange}
        />
      )}
    </FolioRise>
  )
}

/** what can be done with it, two in a row; one that is left over takes a row of its own */
const keysOf = (acts: ExampleActs) =>
  (
    [
      ['adopt', m.examples_adopt, acts.onAdopt],
      ['try', m.editor_loadIntoTry, acts.onTry],
      ['copy', m.editor_copyTest, acts.onCopy],
      ['remove', m.editor_removeTest, acts.onRemove],
    ] as const
  ).filter(([, , act]) => act !== undefined)

function ExampleKeys({ acts }: { readonly acts: ExampleActs }) {
  return (
    <div {...stylex.props(styles.keys)}>
      {keysOf(acts).map(([id, words, act]) => (
        <Button
          key={id}
          variant="outline"
          data-testid={`formula-example-${id}`}
          onClick={act}
          className={stylex.props(styles.key, id === 'remove' && styles.remove).className}
        >
          {words()}
        </Button>
      ))}
    </div>
  )
}

function ExampleForm({
  parameters,
  example,
  index,
  tried,
  writable,
  onChange,
}: {
  readonly parameters: NormalizedInputSchema
  readonly example: DraftExample
  readonly index: number
  readonly tried: Tried | undefined
  readonly writable: boolean
  readonly onChange: (next: DraftExample) => void
}) {
  const locale = useLocale()
  const columns = columnsOf(parameters, locale)
  // What is typed is held here while the sheet is open: a number is kept in
  // the one spelling its value has, and writing that back would take the zero
  // out of `1.0`.
  const [drafts, setDrafts] = useState<Readonly<Record<string, FieldDraft>>>(() =>
    draftsFromStored(parameters, example.input),
  )
  const [expected, setExpected] = useState(() => amountTyped(example.expected))
  const [sent, setSent] = useState(example.expected)
  // it was made what the formula comes to
  if (example.expected !== sent) {
    setSent(example.expected)
    setExpected(amountTyped(example.expected))
  }
  const problems = cellProblems(tried)
  const wrongExpected = expectedProblem(tried)
  const outcome = tried?.outcome ?? null
  const came = amountOf(outcome)
  return (
    <div data-testid="formula-example-sheet" {...stylex.props(styles.body)}>
      <div {...stylex.props(styles.card, styles.named)}>
        <label htmlFor={`${example.key}-name`} {...stylex.props(styles.label)}>
          {m.editor_testName()}
        </label>
        <input
          id={`${example.key}-name`}
          type="text"
          {...noAutofill}
          readOnly={!writable}
          value={example.name}
          placeholder={exampleName({ name: '' }, index)}
          onChange={(event) => onChange(writtenIn(example, NAME, event.target.value, locale))}
          {...stylex.props(styles.box)}
        />
      </div>
      {columns.length > 0 && (
        <fieldset disabled={!writable} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
          <div {...stylex.props(styles.card)}>
            {columns.map((column) => (
              <TrialField
                key={column.key}
                column={column}
                draft={drafts[column.key]}
                onDraft={(draft) => {
                  setDrafts((now) => ({ ...now, [column.key]: draft }))
                  onChange(writtenIn(example, column, String(draft), locale))
                }}
                wrong={problems.get(column.key)}
                lit={false}
                phone
              />
            ))}
          </div>
        </fieldset>
      )}
      <div {...stylex.props(styles.card)}>
        <div {...stylex.props(styles.named)}>
          <label htmlFor={`${example.key}-expected`} {...stylex.props(styles.label)}>
            {m.examples_expectedColumn()}
          </label>
          <input
            id={`${example.key}-expected`}
            type="text"
            inputMode="decimal"
            {...noAutofill}
            readOnly={!writable}
            aria-invalid={wrongExpected !== undefined || undefined}
            value={expected}
            placeholder={m.examples_noExpectation()}
            onChange={(event) => {
              const next = writtenIn(example, EXPECTED, event.target.value, locale)
              setExpected(event.target.value)
              setSent(next.expected)
              onChange(next)
            }}
            {...stylex.props(styles.box, wrongExpected !== undefined && styles.wrong)}
          />
          {wrongExpected !== undefined && (
            <p role="alert" {...stylex.props(styles.note)}>
              {wrongExpected}
            </p>
          )}
        </div>
        <div {...stylex.props(styles.named, styles.ruled)}>
          <span {...stylex.props(styles.label)}>{m.report_actualColumn()}</span>
          <span {...stylex.props(styles.came, tried?.verdict === 'failed' && styles.wrong)}>
            {came !== undefined ? (
              <>
                {amountWords(came)}
                <ExampleMark verdict={tried?.verdict ?? 'not-run'} />
              </>
            ) : (
              <span {...stylex.props(styles.said)}>
                {outcome === null || outcome.outcome === 'invalid'
                  ? m.examples_notRun()
                  : outcomeWords(outcome, parameters, locale)}
              </span>
            )}
          </span>
        </div>
      </div>
    </div>
  )
}
