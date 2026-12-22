import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { generated } from '@qualy/ui/generated'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { EmptyRow } from '@qualy/ui/empty-row'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { ArrowRightIcon, PencilIcon, SparklesIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import type { NormalizedInputSchema } from '@qualy/value-schema'

import type { FormulaEditorTest } from '../../surfaces.ts'
import { inputFactsOf, reasonWords, type ReportProblem } from '../report-words.ts'
import { workbenchStyles as w } from '../workbench-styles.ts'
import {
  choiceOf,
  decidedEarlier,
  inputChanges,
  isFormatMove,
  shownOf,
  type Decision,
  type ReviewRow,
} from './candidate-review.ts'
import { verdictOf } from './review-state.ts'
import type { CandidateReview, CaseResult } from './use-candidate-review.ts'
import * as m from '#messages'

// The examples of a proposal under review, as a table under the source.
//
// A line says what the proposal would do with one example - which
// parameters it would give another value, what it should come to before and
// after, why, and what the proposed source makes of it - and takes the
// author's choice of three: accept it, reject it, or write the example
// themselves. Nothing is chosen for them: a line waits, marked, until they
// choose, and what the source makes of it is tried again for whichever they
// chose. While a line waits, what the trial made of it is said as what
// would be, not as what is. An example the proposal leaves alone is still
// theirs to rewrite or take out, and stays out of the way while it passes.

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
  named: { display: 'inline-flex', minWidth: 0, gap: 6, alignItems: 'center' },
  waitingDot: {
    flexShrink: 0,
    width: 6,
    height: 6,
    borderRadius: '9999px',
    backgroundColor: tokens.warning,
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
  unnamed: { color: tokens.mutedForeground },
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
  // Why the proposal says what it says of the line: its own words, set off
  // by a rule and begun with its mark and its name, in the ink of words
  // nobody on this page wrote.
  note: {
    display: 'block',
    marginTop: 3,
    paddingInlineStart: 8,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    fontSize: 12,
    lineHeight: '18px',
    overflowWrap: 'anywhere',
  },
  noteMark: { display: 'inline-block', marginInlineEnd: 4, verticalAlign: '-2px' },
  noteBy: { marginInlineEnd: 8, fontWeight: 600, whiteSpace: 'nowrap' },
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
  absent: { color: tokens.mutedForeground },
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
  // what would be, if the author took what the line proposes: not yet so
  verdictWould: { color: tokens.surfaceMutedForeground },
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
  dotWould: { backgroundColor: 'transparent', boxShadow: `inset 0 0 0 1.5px ${tokens.success}` },
  dotFailed: { backgroundColor: tokens.danger },
  dotFix: { backgroundColor: tokens.warning },
  dotRemoved: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1.5px ${tokens.mutedForeground}`,
  },
  spinner: { width: 11, height: 11 },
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

/** an example the proposal leaves alone and that still does what it should */
const quiet = (review: CandidateReview, row: ReviewRow) => {
  if (choiceOf(row, review.choices) !== null) return false
  const verdict = verdictOf(review, row)
  return verdict === 'passed' || verdict === 'unexpected' || verdict === 'working'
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
  decided: m.review_kindDecided,
  putBack: m.review_kindPutBack,
} as const

function Line({
  review,
  row,
  narrow,
  mark,
  schemas,
  onEdit,
}: {
  readonly review: CandidateReview
  readonly row: ReviewRow
  readonly narrow: boolean
  /** the mark of whoever put the proposal up */
  readonly mark: 'sparkles' | undefined
  /** the parameters as the proposal was made from, and as it would have them */
  readonly schemas: {
    readonly before: NormalizedInputSchema | null
    readonly after: NormalizedInputSchema | null
  }
  /** opens the row for the author to write it themselves */
  readonly onEdit: (row: ReviewRow) => void
}) {
  const locale = useLocale()
  const choice = choiceOf(row, review.choices)
  const custom = choice === 'custom'
  const waiting = choice === 'pending'
  const rejected = choice === 'rejected'
  const shown = shownOf(row, review.choices)
  const verdict = verdictOf(review, row)
  const result: CaseResult | undefined =
    review.trial.state === 'done' ? review.trial.results[row.key] : undefined
  // What the line describes: the author's own version where there is one,
  // and otherwise the proposal's - which stays on show, set back, once they
  // reject it - against what rejecting it leaves: what the author settled
  // on earlier in the exchange, or the example as the editor holds it.
  const told = custom ? shown : row.proposed
  const before = row.kept ?? row.original
  const decided = decidedEarlier(row)
  const moved = before !== null && told !== null ? inputChanges(before.input, told.input) : []
  const repriced = before !== null && told !== null && before.expected !== told.expected
  // a change back to what the editor holds, over what the author settled on
  const putBack =
    row.kind === 'change' &&
    !decided &&
    row.kept !== null &&
    row.original !== null &&
    JSON.stringify(row.proposed) === JSON.stringify(row.original) &&
    JSON.stringify(row.kept) !== JSON.stringify(row.original)
  const kind = custom
    ? shown === null
      ? 'dropped'
      : 'edited'
    : decided
      ? 'decided'
      : row.kind === 'add' || row.kind === 'remove'
        ? row.kind
        : row.kind === 'keep'
          ? null
          : putBack
            ? 'putBack'
            : moved.length > 0 && repriced
              ? 'both'
              : repriced
                ? 'expected'
                : isFormatMove(row, schemas.after)
                  ? 'format'
                  : 'input'

  const word = (schema: NormalizedInputSchema | null, parameter: string, value: unknown) =>
    value === undefined
      ? m.review_valueNone()
      : (inputFactsOf(locale, schema, { [parameter]: value })[0]?.value ?? String(value))
  const title = (parameter: string) =>
    inputFactsOf(locale, schemas.after ?? schemas.before, { [parameter]: '' })[0]?.label ??
    parameter

  // where none of the line's parameters move: what the example asks, as it stands
  const stands = told ?? row.original
  const facts =
    moved.length > 0
      ? []
      : inputFactsOf(
          locale,
          // an input is read under the parameters it was written for
          stands === row.original
            ? (schemas.before ?? schemas.after)
            : (schemas.after ?? schemas.before),
          stands?.input,
        )
  const problems = (result?.problems as readonly ReportProblem[] | undefined) ?? []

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
            {word(schemas.before, one.parameter, one.before)}
          </span>
          <ArrowRightIcon size={11} aria-hidden {...stylex.props(styles.arrow)} />
          <span {...stylex.props(styles.now)}>{word(schemas.after, one.parameter, one.after)}</span>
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
      {row.reason === null || custom ? null : (
        <span
          data-testid="formula-review-note"
          {...stylex.props(styles.note, generated.rule, generated.ink, rejected && styles.left)}
        >
          {mark === 'sparkles' ? (
            <SparklesIcon
              size={12}
              aria-hidden
              {...stylex.props(generated.mark, styles.noteMark)}
            />
          ) : null}
          <span {...stylex.props(styles.noteBy)}>{review.proposal.title}</span>
          {row.reason}
        </span>
      )}
      {problems.slice(0, 2).map((problem, index) => (
        <span key={index} role="alert" {...stylex.props(styles.problem)}>
          {problem.parameter === undefined ? '' : `${title(problem.parameter)}：`}
          {reasonWords(problem)}
        </span>
      ))}
    </span>
  )

  const expectedOf = (test: FormulaEditorTest | null | undefined) =>
    test === null || test === undefined || test.expected === ''
      ? m.examples_expectedNone()
      : test.expected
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
      <span
        data-testid="formula-review-expected"
        {...stylex.props(
          styles.number,
          ((shown ?? stands)?.expected ?? '') === '' && styles.absent,
        )}
      >
        {expectedOf(shown ?? stands)}
      </span>
    )
  const actual = (
    <span
      data-testid="formula-review-actual"
      {...stylex.props(
        styles.number,
        result?.actual === undefined && styles.absent,
        verdict === 'failed' && styles.wrong,
      )}
    >
      {shown === null ? '—' : (result?.actual ?? m.examples_actualNone())}
    </span>
  )

  // While a change or an addition waits, the trial ran what it proposes:
  // that it passes is what would be, and is not said in the colour of what is.
  const would = waiting && verdict === 'passed' && (row.kind === 'change' || row.kind === 'add')
  const verdictWords =
    shown === null ? (
      // taken out: nothing is run, and the line says what becomes of it
      <span
        data-testid="formula-review-result"
        data-verdict="removed"
        {...stylex.props(styles.verdict, styles.verdictWould)}
      >
        <span aria-hidden {...stylex.props(styles.dot, styles.dotRemoved)} />
        {m.review_removes()}
      </span>
    ) : (
      <span
        data-testid="formula-review-result"
        data-verdict={verdict}
        data-would={would ? true : undefined}
        {...stylex.props(
          styles.verdict,
          verdict === 'passed' && (would ? styles.verdictWould : styles.verdictPassed),
          verdict === 'failed' && styles.verdictFailed,
          verdict === 'fix' && styles.verdictFix,
        )}
      >
        {verdict === 'working' ? (
          <Spinner aria-hidden xstyle={styles.spinner} />
        ) : (
          <span
            aria-hidden
            {...stylex.props(
              styles.dot,
              verdict === 'passed' && (would ? styles.dotWould : styles.dotPassed),
              verdict === 'failed' && styles.dotFailed,
              verdict === 'fix' && styles.dotFix,
            )}
          />
        )}
        {would
          ? m.review_passesIfTaken()
          : {
              passed: m.editor_resultPassed,
              failed: m.report_failed,
              fix: m.examples_needsFix,
              unexpected: m.examples_noExpectation,
              working: m.review_trying,
              untried: m.examples_notRun,
            }[verdict]()}
      </span>
    )

  const name = (shown ?? before ?? row.proposed)?.name ?? ''
  // an example is rewritten against the proposed parameters, once those are known
  const editable = !review.locked && schemas.after !== null
  const edit = (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={m.review_editExample()}
      title={m.review_editExample()}
      disabled={!editable}
      data-testid="formula-review-edit"
      onClick={() => onEdit(row)}
    >
      <PencilIcon />
    </Button>
  )
  // what the proposal leaves alone, and the author's earlier word it says nothing new of
  const deciding =
    row.kind === 'keep' || decided ? (
      // an example the proposal leaves alone is the author's to rewrite or take out, as in the editor
      <span {...stylex.props(narrow ? styles.choiceCard : styles.choice)}>
        {custom ? (
          <Button
            variant="ghost"
            size="xs"
            disabled={review.locked}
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
            disabled={review.locked}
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
            editable &&
            custom &&
            event.target instanceof HTMLInputElement &&
            event.target.value === 'custom'
          )
            onEdit(row)
        }}
      >
        <ToggleGroup
          size="xs"
          aria-label={m.review_choiceOf({ name: name === '' ? m.examples_unnamed() : name })}
          // a choice not made yet is none of the three
          value={waiting ? '' : (choice ?? '')}
          disabled={review.locked}
          onValueChange={(next) => {
            // their own version is written first, and chosen once it is
            if (next === 'custom' && !(row.key in review.choices.edits)) onEdit(row)
            else review.decide(row.key, next as Exclude<Decision, 'pending'>)
          }}
        >
          <ToggleGroupItem value="accepted">{m.review_take()}</ToggleGroupItem>
          <ToggleGroupItem value="rejected">{m.review_leave()}</ToggleGroupItem>
          <ToggleGroupItem value="custom" disabled={!editable}>
            <span {...stylex.props(styles.customLabel)}>
              <PencilIcon aria-hidden {...stylex.props(styles.pencil)} />
              {m.review_custom()}
            </span>
          </ToggleGroupItem>
        </ToggleGroup>
      </span>
    )

  const named = (
    <span {...stylex.props(styles.named)}>
      <span
        title={name}
        {...stylex.props(styles.name, name === '' && styles.unnamed, shown === null && styles.gone)}
      >
        {name === '' ? m.examples_unnamed() : name}
      </span>
      {waiting ? (
        <span role="img" aria-label={m.review_waiting()} {...stylex.props(styles.waitingDot)} />
      ) : null}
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

export function ReviewExamples({
  review,
  narrow,
  mark,
  onEdit,
}: {
  readonly review: CandidateReview
  readonly narrow: boolean
  /** the mark of whoever put the proposal up, worn by what it says of a line */
  readonly mark: 'sparkles' | undefined
  readonly onEdit: (row: ReviewRow) => void
}) {
  // the examples the proposal leaves alone, and that still pass, wait behind a line
  const [all, setAll] = useState(false)
  const settled = review.rows.filter((row) => quiet(review, row))
  const rows = all ? review.rows : review.rows.filter((row) => !settled.includes(row))
  const schemas = {
    before: review.base?.inputSchema ?? null,
    after: 'contract' in review.trial ? (review.trial.contract?.inputSchema ?? null) : null,
  }
  if (review.rows.length === 0)
    return (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{m.review_noExamples()}</EmptyRow>
      </div>
    )
  return (
    <>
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
          <Line
            key={row.key}
            review={review}
            row={row}
            narrow={narrow}
            mark={mark}
            schemas={schemas}
            onEdit={onEdit}
          />
        ))}
        {settled.length === 0 ? null : (
          <p {...stylex.props(styles.tail)} data-testid="formula-review-untouched">
            {m.review_untouched({ count: settled.length })}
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
    </>
  )
}
