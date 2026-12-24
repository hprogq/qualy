import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { EmptyRow } from '@qualy/ui/empty-row'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { ArrowRightIcon, PencilIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import type { ProposedExample } from '../../surfaces.ts'
import { amountOf, type Tried, type Verdict } from '../language/use-outcomes.ts'
import { inputFactsOf, outcomeWords } from '../words/report-words.ts'
import { ToneDot, type Tone } from '../workbench/workbench-parts.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import {
  choiceOf,
  inputChanges,
  isFormatMove,
  shownOf,
  type Decision,
  type ReviewRow,
} from './candidate-review.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// The examples of a proposal, as a table under the source.
//
// A line says what the proposal would do with one example - which parameters
// it would give another value, what it should come to before and after, and
// what the proposed formula makes of it - and takes its author's choice of
// three: accept it, reject it, or write the example themselves. What the
// formula makes of it follows whichever they chose. An example the proposal
// leaves alone is still theirs to rewrite or take out, and stays out of the
// way while it does what it should.

/** how many changed parameters or facts a line shows before it counts the rest */
const LINES_SHOWN = 3

const styles = stylex.create({
  columns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) minmax(0, 2fr) 5.5rem 5.5rem 6.5rem 11rem',
      '@container (max-width: 960px)': 'minmax(0, 1fr) minmax(0, 2fr) 4.5rem 4.5rem 6rem 11rem',
    },
    columnGap: { default: 16, '@container (max-width: 960px)': 8 },
    paddingInline: 16,
  },
  // above the rows in their own scroll, so the two share one width
  head: {
    position: 'sticky',
    top: 0,
    zIndex: 1,
    height: 30,
    flexShrink: 0,
    alignItems: 'center',
    fontSize: 11,
    fontWeight: 500,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  end: { textAlign: 'right' },
  // the result stands apart from the numbers before it
  verdictCell: { minWidth: 0, paddingLeft: { default: 16, '@container (max-width: 960px)': 10 } },
  row: {
    position: 'relative',
    alignItems: 'start',
    paddingBlock: 9,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // what a line proposed, once the author left it: still readable, set back
  left: { opacity: 0.5 },
  card: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    paddingBlock: 12,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  cardLine: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  spring: { flexGrow: 1 },
  nameCell: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 4 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
  },
  gone: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  kind: {
    alignSelf: 'flex-start',
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 18,
    paddingInline: 6,
    borderRadius: 4,
    fontSize: 11,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  kindRemove: { backgroundColor: tokens.dangerSurface, color: tokens.danger },
  kindAdd: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    color: tokens.successForeground,
  },
  changes: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 2, paddingBlock: 1 },
  change: {
    display: 'flex',
    minWidth: 0,
    overflowWrap: 'anywhere',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    fontSize: 12,
    lineHeight: '18px',
  },
  label: { minWidth: 0, color: tokens.mutedForeground },
  was: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  now: { color: tokens.foreground, fontWeight: 500 },
  value: { minWidth: 0, color: tokens.surfaceMutedForeground, overflowWrap: 'anywhere' },
  arrow: { flexShrink: 0, alignSelf: 'center', color: tokens.mutedForeground },
  rest: { fontSize: 11, lineHeight: '16px', color: tokens.mutedForeground },
  problem: { fontSize: 11.5, lineHeight: '17px', color: tokens.danger, overflowWrap: 'anywhere' },
  number: {
    minWidth: 0,
    textAlign: 'right',
    fontSize: 12.5,
    lineHeight: '19px',
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  numberStack: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end' },
  // a card has the room to say it on one line
  numberLine: { display: 'inline-flex', alignItems: 'baseline', gap: 6 },
  wrong: { color: tokens.danger },
  verdict: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
    fontSize: 12,
    lineHeight: '19px',
    overflowWrap: 'anywhere',
    color: tokens.mutedForeground,
  },
  verdictPassed: { color: tokens.successForeground },
  // taken out: what becomes of it is said in the ink of what is not there
  verdictGone: { color: tokens.surfaceMutedForeground },
  verdictFailed: { color: tokens.danger },
  verdictFix: { color: tokens.warningForeground },
  dot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)`,
  },
  dotPassed: { backgroundColor: tokens.success },
  dotFailed: { backgroundColor: tokens.danger },
  dotFix: { backgroundColor: tokens.warning },
  dotRemoved: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1.5px ${tokens.mutedForeground}`,
  },
  choice: { display: 'inline-flex', alignItems: 'center', justifySelf: 'end', gap: 4 },
  choiceCard: { display: 'flex', alignItems: 'center', gap: 6 },
  customLabel: { display: 'flex', alignItems: 'center', gap: 3 },
  pencil: { width: '1em', height: '1em' },
  tail: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 10,
    paddingInline: 16,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  link: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: tokens.foreground,
    fontFamily: 'inherit',
    fontSize: 12,
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
})

const NOTHING: Tried = { verdict: 'not-run', outcome: null, fresh: true }

const VERDICTS: Readonly<Record<Verdict, readonly [words: () => string, tone: Tone]>> = {
  passed: [m.editor_resultPassed, 'good'],
  failed: [m.report_failed, 'bad'],
  fix: [m.examples_needsFix, 'warn'],
  unexpected: [m.examples_noExpectation, 'quiet'],
  working: [m.review_trying, 'working'],
  'not-run': [m.examples_notRun, 'quiet'],
}

const KIND = {
  format: m.review_kindFormat,
  input: m.review_kindInput,
  expected: m.review_kindExpected,
  both: m.review_kindBoth,
  add: m.review_kindAdd,
  remove: m.review_kindRemove,
  edited: m.review_kindEdited,
  dropped: m.review_kindDropped,
} as const

/** what the line is about, in a word: the author's own version, or else what is proposed */
const kindOfRow = (
  row: ReviewRow,
  choice: Decision | null,
  shown: ProposedExample | null,
  parameters: NormalizedInputSchema,
): keyof typeof KIND | null => {
  if (choice === 'custom') return shown === null ? 'dropped' : 'edited'
  const { kind, before, after } = row
  if (kind === 'keep') return null
  if (kind !== 'change' || before === null || after === null) return kind as 'add' | 'remove'
  const repriced = before.expected !== after.expected
  if (inputChanges(before.input, after.input).length === 0) return 'expected'
  if (repriced) return 'both'
  return isFormatMove(row, parameters) ? 'format' : 'input'
}

function Line({
  review,
  row,
  narrow,
  locked,
  onEdit,
}: {
  readonly review: CandidateReview
  readonly row: ReviewRow
  readonly narrow: boolean
  /** it is being saved: no choice is taken now */
  readonly locked: boolean
  /** opens the row for the author to write it themselves */
  readonly onEdit: (row: ReviewRow) => void
}) {
  const locale = useLocale()
  const { base, formula } = review.proposal
  const choice = choiceOf(row, review.choices)
  const custom = choice === 'custom'
  const rejected = choice === 'rejected'
  const shown = shownOf(row, review.choices)
  const { verdict, outcome } = review.tried.get(row.key) ?? NOTHING
  // What the line describes: the author's own version where there is one, and
  // otherwise the proposal's - which stays on show, set back, once they reject
  // it - against the example there is.
  const told = custom ? shown : row.after
  const { before } = row
  const moved = before !== null && told !== null ? inputChanges(before.input, told.input) : []
  const repriced = before !== null && told !== null && before.expected !== told.expected
  const kind = kindOfRow(row, choice, shown, formula.parameters)

  const word = (parameters: NormalizedInputSchema, name: string, value: unknown) =>
    value === undefined
      ? m.review_valueNone()
      : (inputFactsOf(locale, parameters, { [name]: value })[0]?.value ?? String(value))
  const title = (name: string) =>
    inputFactsOf(
      locale,
      Object.hasOwn(formula.parameters.properties, name) ? formula.parameters : base.parameters,
      { [name]: '' },
    )[0]?.label ?? name

  // where none of the line's parameters move: what the example asks, as it
  // stands, read under the parameters it was written for
  const stands = told ?? before
  const facts =
    moved.length > 0
      ? []
      : inputFactsOf(
          locale,
          stands === before ? base.parameters : formula.parameters,
          stands?.input,
        )
  const problem =
    outcome === null || shown === null ? null : outcomeWords(outcome, formula.parameters, locale)

  const detail = (
    <span {...stylex.props(styles.changes)}>
      {moved.slice(0, LINES_SHOWN).map((one) => (
        <span
          key={one.parameter}
          data-change="input"
          {...stylex.props(styles.change, rejected && styles.left)}
        >
          <span {...stylex.props(styles.label)}>{title(one.parameter)}</span>
          <span {...stylex.props(styles.was)}>
            {word(base.parameters, one.parameter, one.before)}
          </span>
          <ArrowRightIcon size={11} aria-hidden {...stylex.props(styles.arrow)} />
          <span {...stylex.props(styles.now)}>
            {word(formula.parameters, one.parameter, one.after)}
          </span>
        </span>
      ))}
      {moved.length > LINES_SHOWN ? (
        <span {...stylex.props(styles.rest)}>
          {m.review_moreChanges({ count: moved.length - LINES_SHOWN })}
        </span>
      ) : null}
      {facts.slice(0, LINES_SHOWN).map((fact) => (
        <span key={fact.label} {...stylex.props(styles.change, shown === null && styles.left)}>
          <span {...stylex.props(styles.label)}>{fact.label}</span>
          <span {...stylex.props(styles.value)}>{fact.value}</span>
        </span>
      ))}
      {facts.length > LINES_SHOWN ? (
        <span {...stylex.props(styles.rest)}>
          {m.examples_inputMore({ count: facts.length - LINES_SHOWN })}
        </span>
      ) : null}
      {problem === null ? null : (
        <span role="alert" {...stylex.props(styles.problem)}>
          {problem}
        </span>
      )}
    </span>
  )

  const expectedOf = (example: ProposedExample | null) =>
    example === null || example.expected === '' ? m.examples_expectedNone() : example.expected
  const expected =
    repriced && !rejected ? (
      <span
        data-change="expected"
        {...stylex.props(styles.number, narrow ? styles.numberLine : styles.numberStack)}
      >
        <span {...stylex.props(styles.was)}>{expectedOf(before)}</span>
        {narrow ? <ArrowRightIcon size={11} aria-hidden {...stylex.props(styles.arrow)} /> : null}
        <span {...stylex.props(styles.now)}>{expectedOf(told)}</span>
      </span>
    ) : (
      <span data-testid="formula-review-expected" {...stylex.props(styles.number)}>
        {expectedOf(shown ?? stands)}
      </span>
    )
  const actual = (
    <span
      data-testid="formula-review-actual"
      {...stylex.props(styles.number, verdict === 'failed' && styles.wrong)}
    >
      {shown === null ? null : amountOf(outcome)}
    </span>
  )

  const [words, tone] = VERDICTS[verdict]
  const verdictWords =
    shown === null ? (
      // taken out: nothing is run, and the line says what becomes of it
      <span
        data-testid="formula-review-result"
        data-verdict="removed"
        {...stylex.props(styles.verdict, styles.verdictGone)}
      >
        <span aria-hidden {...stylex.props(styles.dot, styles.dotRemoved)} />
        {m.review_removes()}
      </span>
    ) : (
      <span
        data-testid="formula-review-result"
        data-verdict={verdict}
        {...stylex.props(
          styles.verdict,
          verdict === 'passed' && styles.verdictPassed,
          verdict === 'failed' && styles.verdictFailed,
          verdict === 'fix' && styles.verdictFix,
        )}
      >
        <ToneDot tone={tone} />
        {words()}
      </span>
    )

  const { name } = (shown ?? before ?? row.after)!
  const edit = (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={m.review_editExample()}
      title={m.review_editExample()}
      disabled={locked}
      data-testid="formula-review-edit"
      onClick={() => onEdit(row)}
    >
      <PencilIcon />
    </Button>
  )
  const deciding =
    row.kind === 'keep' ? (
      <span {...stylex.props(narrow ? styles.choiceCard : styles.choice)}>
        {custom ? (
          <Button
            variant="ghost"
            size="xs"
            disabled={locked}
            data-testid="formula-review-revert"
            onClick={() => review.revert(row.key)}
          >
            <Undo2Icon aria-hidden />
            {m.review_revert()}
          </Button>
        ) : null}
        {shown === null ? null : edit}
        {custom ? null : (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={m.editor_removeTest()}
            title={m.editor_removeTest()}
            disabled={locked}
            data-testid="formula-review-drop"
            onClick={() => review.edit(row.key, null)}
          >
            <Trash2Icon />
          </Button>
        )}
      </span>
    ) : (
      <span
        {...stylex.props(narrow ? styles.choiceCard : styles.choice)}
        // A radio already selected emits no change. A second press edits
        // that choice, with the same hit area for keyboard and pointer.
        onClickCapture={(event) => {
          if (
            !locked &&
            custom &&
            event.target instanceof HTMLInputElement &&
            event.target.value === 'custom'
          )
            onEdit(row)
        }}
      >
        <ToggleGroup
          size="xs"
          aria-label={m.review_choiceOf({ name })}
          value={choice ?? ''}
          disabled={locked}
          onValueChange={(next) => {
            // their own version is written first, and chosen once it is
            if (next === 'custom' && !(row.key in review.choices.edits)) onEdit(row)
            else review.decide(row.key, next as Decision)
          }}
        >
          <ToggleGroupItem value="accepted">{m.review_take()}</ToggleGroupItem>
          <ToggleGroupItem value="rejected">{m.review_leave()}</ToggleGroupItem>
          <ToggleGroupItem value="custom">
            <span {...stylex.props(styles.customLabel)}>
              <PencilIcon aria-hidden {...stylex.props(styles.pencil)} />
              {m.review_custom()}
            </span>
          </ToggleGroupItem>
        </ToggleGroup>
      </span>
    )

  const named = (
    <span title={name} {...stylex.props(styles.name, shown === null && styles.gone)}>
      {name}
    </span>
  )
  const chip =
    kind === null ? null : (
      <span
        data-testid="formula-review-kind"
        data-kind={kind}
        {...stylex.props(
          styles.kind,
          (kind === 'remove' || kind === 'dropped') && styles.kindRemove,
          kind === 'add' && styles.kindAdd,
        )}
      >
        {KIND[kind]()}
      </span>
    )
  const marks = {
    'data-testid': 'formula-review-row',
    'data-kind': row.kind,
    'data-choice': choice ?? undefined,
    'data-key': row.key,
  }

  if (narrow)
    return (
      <div {...marks} {...stylex.props(styles.card)}>
        <div {...stylex.props(styles.cardLine)}>
          {named}
          {chip}
          <span {...stylex.props(styles.spring)} />
          {verdictWords}
        </div>
        {detail}
        <div {...stylex.props(styles.cardLine)}>
          <span {...stylex.props(styles.label)}>{m.examples_expectedColumn()}</span>
          {expected}
          <span {...stylex.props(styles.label)}>{m.report_actualColumn()}</span>
          {actual}
        </div>
        {deciding}
      </div>
    )
  return (
    <div {...marks} {...stylex.props(styles.columns, styles.row)}>
      <span {...stylex.props(styles.nameCell)}>
        {named}
        {chip}
      </span>
      {detail}
      {expected}
      {actual}
      <span {...stylex.props(styles.verdictCell)}>{verdictWords}</span>
      {deciding}
    </div>
  )
}

/** an example the proposal leaves alone and that still does what it should */
const isQuiet = ({ choices, tried }: CandidateReview, row: ReviewRow): boolean =>
  choiceOf(row, choices) === null &&
  ['passed', 'unexpected', 'working'].includes(tried.get(row.key)?.verdict ?? 'not-run')

export function ReviewExamples({
  review,
  narrow,
  locked,
  onEdit,
}: {
  readonly review: CandidateReview
  readonly narrow: boolean
  readonly locked: boolean
  readonly onEdit: (row: ReviewRow) => void
}) {
  // the examples the proposal leaves alone, and that still pass, wait behind a line
  const [all, setAll] = useState(false)
  const quiet = review.rows.filter((row) => isQuiet(review, row))
  const rows = all ? review.rows : review.rows.filter((row) => !quiet.includes(row))
  if (review.rows.length === 0)
    return (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{m.review_noExamples()}</EmptyRow>
      </div>
    )
  return (
    <div {...stylex.props(w.panelScroll, w.reviewScroll)} data-testid="formula-review-examples">
      {narrow ? null : (
        <div {...stylex.props(styles.columns, styles.head)}>
          <span>{m.editor_testName()}</span>
          <span>{m.review_changeColumn()}</span>
          <span {...stylex.props(styles.end)}>{m.examples_expectedColumn()}</span>
          <span {...stylex.props(styles.end)}>{m.report_actualColumn()}</span>
          <span {...stylex.props(styles.verdictCell)}>{m.report_outcome()}</span>
          <span {...stylex.props(styles.end)}>{m.review_choiceColumn()}</span>
        </div>
      )}
      {rows.map((row) => (
        <Line key={row.key} {...{ review, row, narrow, locked, onEdit }} />
      ))}
      {quiet.length === 0 ? null : (
        <p {...stylex.props(styles.tail)} data-testid="formula-review-untouched">
          {m.review_untouched({ count: quiet.length })}
          <button
            type="button"
            onClick={() => setAll((now) => !now)}
            {...stylex.props(styles.link)}
          >
            {(all ? m.review_untouchedHide : m.review_untouchedShow)()}
          </button>
        </p>
      )}
    </div>
  )
}
