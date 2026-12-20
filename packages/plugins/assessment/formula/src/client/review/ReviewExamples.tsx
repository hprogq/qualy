import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Spinner } from '@qualy/ui/spinner'
import { EmptyRow } from '@qualy/ui/empty-row'
import { ArrowRightIcon, MoreVerticalIcon } from 'lucide-react'
import type { NormalizedInputSchema } from '@qualy/value-schema'

import type { FormulaEditorTest } from '../../surfaces.ts'
import { inputFactsOf, reasonWords, type ReportProblem } from '../report-words.ts'
import { workbenchStyles as w } from '../workbench-styles.ts'
import { decisionOf, inputChanges, shownOf, waits, type ReviewRow } from './candidate-review.ts'
import type { CandidateReview, CaseResult } from './use-candidate-review.ts'
import * as m from '#messages'

// The examples of a proposal under review, as a table under the source.
//
// A line says what the proposal would do with one example - which
// parameters it would give another value, what it should come to before and
// after, what the proposed source makes of it - and takes the author's
// choice. Nothing is taken for them: a line waits, marked, until they take
// it, leave it, rewrite it or take the example out, and what the source
// makes of it is tried again for whichever they chose. Examples the
// proposal leaves alone stay out of the way while they still pass, and
// come forward when they do not.

/** how many changed parameters or facts a line shows before it counts the rest */
const LINES_SHOWN = 3

const styles = stylex.create({
  columns: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.8fr) 6.5rem 4.5rem 6.5rem 12.5rem',
    columnGap: 16,
    paddingInline: 16,
  },
  head: {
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
  row: {
    alignItems: 'start',
    paddingBlock: 9,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // a line that waits for the author: the standing colour at its edge, and a breath of it across
  waiting: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 8%, transparent)`,
    boxShadow: `inset 3px 0 0 ${tokens.warning}`,
  },
  // what a line proposed, once the author left it: still readable, set back
  left: { opacity: 0.5 },
  card: {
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
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    fontSize: 12,
    lineHeight: '18px',
  },
  label: { flexShrink: 0, color: tokens.mutedForeground },
  was: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  now: { color: tokens.foreground, fontWeight: 500 },
  value: { minWidth: 0, color: tokens.surfaceMutedForeground, overflowWrap: 'anywhere' },
  arrow: { flexShrink: 0, alignSelf: 'center', color: tokens.mutedForeground },
  rest: { fontSize: 11, lineHeight: '16px', color: tokens.mutedForeground },
  reason: {
    marginTop: 2,
    paddingInlineStart: 8,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    fontSize: 11.5,
    lineHeight: '17px',
    color: tokens.mutedForeground,
  },
  problem: { fontSize: 11.5, lineHeight: '17px', color: tokens.danger },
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
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  verdictPassed: { color: tokens.successForeground },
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
  spinner: { width: 11, height: 11 },
  choice: { display: 'inline-flex', alignItems: 'center', justifySelf: 'end', gap: 4 },
  choiceCard: { display: 'flex', alignItems: 'center', gap: 6 },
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

type Verdict = 'passed' | 'failed' | 'fix' | 'unexpected' | 'working' | 'untried'

const verdictOf = (review: CandidateReview, row: ReviewRow): Verdict => {
  if (review.trial.state === 'running') return 'working'
  if (review.trial.state !== 'done') return 'untried'
  const result = review.trial.results[row.key]
  if (result === undefined) return 'untried'
  if (result.problems !== undefined) return 'fix'
  if (result.passed === true) return 'passed'
  if (result.passed === false || result.refusal !== undefined || result.defect !== undefined)
    return 'failed'
  return 'unexpected'
}

/** how the examples of a review stand, counted once for the tab, the bar and the table */
export const tallyOf = (review: CandidateReview) => {
  let failed = 0
  let unfit = 0
  let tried = 0
  let touched = 0
  for (const row of review.rows) {
    if (row.kind !== 'keep' || review.choices.edits[row.key] !== undefined) touched++
    if (shownOf(row, review.choices) === null) continue
    const verdict = verdictOf(review, row)
    if (verdict === 'failed') failed++
    else if (verdict === 'fix') unfit++
    if (verdict !== 'working' && verdict !== 'untried') tried++
  }
  return { failed, unfit, tried, touched }
}

/** an example the proposal leaves alone and that still does what it should */
const quiet = (review: CandidateReview, row: ReviewRow) => {
  if (row.kind !== 'keep') return false
  if (review.choices.edits[row.key] !== undefined || review.choices.dropped.includes(row.key))
    return false
  const verdict = verdictOf(review, row)
  return verdict === 'passed' || verdict === 'unexpected' || verdict === 'working'
}

const KIND = {
  input: m.review_kindInput,
  expected: m.review_kindExpected,
  both: m.review_kindBoth,
  add: m.review_kindAdd,
  remove: m.review_kindRemove,
  edited: m.review_kindEdited,
  dropped: m.review_kindDropped,
} as const

const CHOICE = {
  change: [m.review_take, m.review_leave],
  add: [m.review_takeAdd, m.review_leaveAdd],
  remove: [m.review_takeRemove, m.review_leaveRemove],
} as const

function Line({
  review,
  row,
  narrow,
  schemas,
  onEdit,
}: {
  readonly review: CandidateReview
  readonly row: ReviewRow
  readonly narrow: boolean
  /** the parameters as the proposal was made from, and as it would have them */
  readonly schemas: {
    readonly before: NormalizedInputSchema | null
    readonly after: NormalizedInputSchema | null
  }
  readonly onEdit: (row: ReviewRow, shown: FormulaEditorTest) => void
}) {
  const locale = useLocale()
  const decision = decisionOf(row, review.choices)
  const edited = review.choices.edits[row.key]
  const dropped = review.choices.dropped.includes(row.key)
  const shown = shownOf(row, review.choices)
  const verdict = verdictOf(review, row)
  const result: CaseResult | undefined =
    review.trial.state === 'done' ? review.trial.results[row.key] : undefined
  const waiting = waits(row, review.choices)
  const own = edited !== undefined || dropped
  // what the proposal says of the line stays on show whichever way it was decided
  const moved =
    !own && row.kind === 'change' && row.original !== null && row.proposed !== null
      ? inputChanges(row.original.input, row.proposed.input)
      : []
  const repriced =
    !own && row.kind === 'change' && row.original !== null && row.proposed !== null
      ? row.original.expected !== row.proposed.expected
      : false
  const kind = dropped
    ? 'dropped'
    : edited !== undefined
      ? 'edited'
      : row.kind === 'add' || row.kind === 'remove'
        ? row.kind
        : row.kind === 'keep'
          ? null
          : moved.length > 0 && repriced
            ? 'both'
            : repriced
              ? 'expected'
              : 'input'
  // the proposal's word on the line was not taken
  const left =
    !own &&
    ((row.kind === 'change' && decision === 'rejected') ||
      (row.kind === 'add' && decision === 'rejected') ||
      (row.kind === 'remove' && decision === 'rejected'))

  const word = (schema: NormalizedInputSchema | null, parameter: string, value: unknown) =>
    value === undefined
      ? m.review_valueNone()
      : (inputFactsOf(locale, schema, { [parameter]: value })[0]?.value ?? String(value))
  const title = (parameter: string) =>
    inputFactsOf(locale, schemas.after ?? schemas.before, { [parameter]: '' })[0]?.label ??
    parameter

  // where the proposal moves none of the line's parameters: what the line asks
  const stands = edited ?? shown ?? row.original ?? row.proposed
  // an input is read under the parameters it was written for
  const asBefore =
    row.kind !== 'add' && edited === undefined && (shown === null || shown === row.original)
  const facts =
    moved.length > 0
      ? []
      : inputFactsOf(
          locale,
          asBefore ? (schemas.before ?? schemas.after) : (schemas.after ?? schemas.before),
          stands?.input,
        )
  const problems = (result?.problems as readonly ReportProblem[] | undefined) ?? []

  const detail = (
    <span {...stylex.props(styles.changes)}>
      {moved.slice(0, LINES_SHOWN).map((one) => (
        <span
          key={one.parameter}
          data-change="input"
          {...stylex.props(styles.change, left && styles.left)}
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
      {row.reason === null || own ? null : (
        <span {...stylex.props(styles.reason, left && styles.left)}>{row.reason}</span>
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
    repriced && !left ? (
      <span
        data-change="expected"
        {...stylex.props(styles.number, narrow ? styles.numberLine : styles.numberStack)}
      >
        <span {...stylex.props(styles.was)}>{expectedOf(row.original)}</span>
        {narrow ? <ArrowRightIcon size={11} aria-hidden {...stylex.props(styles.arrow)} /> : null}
        <span {...stylex.props(styles.now)}>{expectedOf(row.proposed)}</span>
      </span>
    ) : (
      <span
        {...stylex.props(styles.number, (stands?.expected ?? '') === '' && styles.absent)}
        data-testid="formula-review-expected"
      >
        {expectedOf(stands)}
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
      {shown === null ? '' : (result?.actual ?? m.examples_actualNone())}
    </span>
  )

  const verdictWords =
    shown === null ? null : (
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
        {verdict === 'working' ? (
          <Spinner aria-hidden xstyle={styles.spinner} />
        ) : (
          <span
            aria-hidden
            {...stylex.props(
              styles.dot,
              verdict === 'passed' && styles.dotPassed,
              verdict === 'failed' && styles.dotFailed,
              verdict === 'fix' && styles.dotFix,
            )}
          />
        )}
        {{
          passed: m.editor_resultPassed,
          failed: m.report_failed,
          fix: m.examples_needsFix,
          unexpected: m.examples_noExpectation,
          working: m.review_trying,
          untried: m.examples_notRun,
        }[verdict]()}
      </span>
    )

  const pair = row.kind === 'keep' ? null : CHOICE[row.kind]
  // the examples are rewritten against the proposed parameters, once those are known
  const editable = !review.locked && review.trial.state === 'done' && shown !== null
  const removable = !review.locked && (row.kind === 'keep' || row.kind === 'change')
  const choice = (
    <span {...stylex.props(narrow ? styles.choiceCard : styles.choice)}>
      {own ? (
        <Button
          size="xs"
          variant="outline"
          disabled={review.locked}
          data-testid="formula-review-revert"
          onClick={() => review.revert(row.key)}
        >
          {m.review_revert()}
        </Button>
      ) : pair === null ? null : (
        <>
          <Button
            size="xs"
            variant={decision === 'accepted' ? 'default' : 'outline'}
            aria-pressed={decision === 'accepted'}
            disabled={review.locked}
            data-testid="formula-review-take"
            onClick={() => review.decide(row.key, 'accepted')}
          >
            {pair[0]()}
          </Button>
          <Button
            size="xs"
            variant={decision === 'rejected' ? 'secondary' : 'outline'}
            aria-pressed={decision === 'rejected'}
            disabled={review.locked}
            data-testid="formula-review-leave"
            onClick={() => review.decide(row.key, 'rejected')}
          >
            {pair[1]()}
          </Button>
        </>
      )}
      {dropped || (!editable && !removable) ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={m.examples_menu()}
              data-testid="formula-review-menu"
            >
              <MoreVerticalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              data-testid="formula-review-edit"
              disabled={!editable}
              onSelect={() => {
                if (shown !== null) onEdit(row, shown)
              }}
            >
              {m.review_editExample()}
            </DropdownMenuItem>
            {removable ? (
              <DropdownMenuItem
                data-testid="formula-review-drop"
                variant="destructive"
                onSelect={() => review.drop(row.key)}
              >
                {m.editor_removeTest()}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )

  const name = (row.original ?? row.proposed)?.name ?? ''
  const named = (
    <span
      {...stylex.props(styles.name, name === '' && styles.unnamed, shown === null && styles.gone)}
    >
      {name === '' ? m.examples_unnamed() : name}
    </span>
  )
  const chip =
    kind === null ? null : (
      <span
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
    'data-choice': dropped ? 'dropped' : edited !== undefined ? 'edited' : (decision ?? undefined),
    'data-key': row.key,
  }

  if (narrow)
    return (
      <div {...marks} {...stylex.props(styles.card, waiting && styles.waiting)}>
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
        {choice}
      </div>
    )
  return (
    <div {...marks} {...stylex.props(styles.columns, styles.row, waiting && styles.waiting)}>
      <span {...stylex.props(styles.nameCell)}>
        {named}
        {chip}
      </span>
      {detail}
      {expected}
      {actual}
      {verdictWords ?? <span />}
      {choice}
    </div>
  )
}

export function ReviewExamples({
  review,
  narrow,
  onEdit,
}: {
  readonly review: CandidateReview
  readonly narrow: boolean
  readonly onEdit: (row: ReviewRow, shown: FormulaEditorTest) => void
}) {
  // the examples the proposal leaves alone, and that still pass, wait behind a line
  const [all, setAll] = useState(false)
  const settled = review.rows.filter((row) => quiet(review, row))
  const rows = all ? review.rows : review.rows.filter((row) => !settled.includes(row))
  const schemas = {
    before: review.base?.inputSchema ?? null,
    after: review.trial.state === 'done' ? review.trial.contract.inputSchema : null,
  }
  if (review.rows.length === 0)
    return (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{m.review_noExamples()}</EmptyRow>
      </div>
    )
  return (
    <>
      {narrow ? null : (
        <div {...stylex.props(styles.columns, styles.head)}>
          <span>{m.editor_testName()}</span>
          <span>{m.review_changeColumn()}</span>
          <span {...stylex.props(styles.end)}>{m.examples_expectedColumn()}</span>
          <span {...stylex.props(styles.end)}>{m.report_actualColumn()}</span>
          <span>{m.report_outcome()}</span>
          <span {...stylex.props(styles.end)}>{m.review_choiceColumn()}</span>
        </div>
      )}
      <div {...stylex.props(w.panelScroll)} data-testid="formula-review-examples">
        {rows.map((row) => (
          <Line
            key={row.key}
            review={review}
            row={row}
            narrow={narrow}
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
