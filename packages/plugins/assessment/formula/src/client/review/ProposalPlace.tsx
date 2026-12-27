import * as stylex from '@stylexjs/stylex'
import { useMemo, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { inputOrder } from '@qualy/value-schema'
import { SparkleIcon } from 'lucide-react'
import { formulaChanges, type Tally } from '../../changes.ts'
import { CodeDiff } from '../code/CodeDiff.tsx'
import { languageClient, type LanguageState } from '../language/use-language.ts'
import { ParameterChangeRows } from '../history/ChangesView.tsx'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { TrialPanel } from '../trial/TrialPanel.tsx'
import { TrialSheet } from '../trial/TrialSheet.tsx'
import { useTrial } from '../trial/use-trial.ts'
import type { Bench } from '../workbench/bench.ts'
import { problemsOf } from '../workbench/compile-state.ts'
import type { FootTab } from '../workbench/CodePlace.tsx'
import { TrialKey } from '../workbench/DraftEnds.tsx'
import { Work } from '../workbench/Frame.tsx'
import { PanelHead } from '../workbench/PanelHead.tsx'
import { ProblemList } from '../workbench/ProblemList.tsx'
import { VerdictLine, WorkHead } from '../workbench/WorkHead.tsx'
import { Hinted } from '../workbench/workbench-parts.tsx'
import { allDecided, takenExamples } from './candidate-review.ts'
import { parameterChanges } from './parameter-diff.ts'
import { ReviewTable } from './ReviewTable.tsx'
import { failingOf, standingOf } from './review-state.ts'
import { useCandidateReview, type Waiting } from './use-candidate-review.ts'
import * as m from '#messages'

// What somebody proposes, in the places the draft has: its code against the
// draft's where the editor is, its examples to be decided about one by one, a
// try of it at the side, and at the foot of the sheet the two things to do
// with the whole of it.

const styles = stylex.create({
  body: { minHeight: 0, flexGrow: 1, overflow: 'auto', overscrollBehavior: 'contain' },
  parameters: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  same: { margin: 0, padding: '14px 28px', fontSize: 13, color: tokens.mutedForeground },
  text: {
    height: 30,
    paddingBlock: 0,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: null, ':disabled': 0.45 },
  },
  decide: {
    position: 'relative',
    zIndex: 2,
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 62,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlock: 10,
    paddingInline: '28px 24px',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  mark: { width: 18, height: 18, flexShrink: 0, marginInlineEnd: 4 },
  title: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  counts: {
    display: 'flex',
    flexShrink: 0,
    gap: 14,
    marginInlineStart: 12,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  spring: { flexGrow: 1 },
  apply: { minWidth: 150 },
  moved: { color: tokens.warningForeground, fontWeight: 500 },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 4, backgroundColor: marks.due },
})

/** what becomes of the proposal as a whole */
export interface Deciding {
  readonly saving: boolean
  /** the draft is not what it was made from any more */
  readonly stale: boolean
  readonly archived: boolean
  readonly onApply: () => void
  readonly onClose: () => void
  /** has it made again from the draft as it is now */
  readonly onRedo: () => void
}

/** what of the parameters is new or not what it was, for whoever lists them */
export const markedOf = (
  { proposal }: Pick<Waiting, 'proposal'>,
  locale: string,
): ReadonlyMap<string, ParameterMark> =>
  new Map(
    parameterChanges(
      proposal.base.parameters,
      proposal.formula.parameters,
      locale,
    ).parameters.flatMap(({ key, kind }) => (kind === 'removed' ? [] : [[key, kind] as const])),
  )

const touched = ({ added, changed, removed }: Tally): number => added + changed + removed

/** what a proposal touches, as few words as it takes */
export const countWords = ({
  proposal,
  rows,
}: Pick<Waiting, 'proposal' | 'rows'>): readonly string[] => {
  const changes = formulaChanges(proposal.base, proposal.formula)
  const examples = rows.filter(({ kind }) => kind !== 'keep').length
  return [
    ...(changes.code === 0 ? [] : [m.review_countCode({ count: changes.code })]),
    ...(touched(changes.parameters) === 0
      ? []
      : [m.review_countParameters({ count: touched(changes.parameters) })]),
    ...(examples === 0 ? [] : [m.review_countExamples({ count: examples })]),
  ]
}

export function ProposalPlace({
  bench,
  language,
  waiting,
  deciding,
}: {
  readonly bench: Bench
  readonly language: LanguageState
  readonly waiting: Waiting
  readonly deciding: Deciding
}) {
  const locale = useLocale()
  const review = useCandidateReview(waiting, language)
  const trial = useTrial({
    compilation: review.compilation,
    parameters: waiting.proposal.formula.parameters,
    locale,
    // what was tried of the draft is what to try this on as well
    begins: bench.trial.drafts,
  })
  const [trying, setTrying] = useState(false)
  const { proposal, rows, choices, compilation } = review
  const { base, formula, title } = proposal
  const [foot, setFoot] = useState<FootTab>('examples')
  const client = languageClient(language)
  const problems = useMemo(() => problemsOf(compilation, client), [compilation, client])
  const changes = useMemo(
    () => parameterChanges(base.parameters, formula.parameters, locale),
    [base.parameters, formula.parameters, locale],
  )
  const marked = useMemo(() => markedOf({ proposal }, locale), [proposal, locale])
  const { verdict, appliable } = standingOf(review, deciding)
  const failing = failingOf(review)
  const errors = problems.filter(({ severity }) => severity === 'error').length
  const open = rows.some(({ kind }) => kind !== 'keep')
  const all = (decision: 'accepted' | 'rejected') =>
    review.onChoices((now) => allDecided(now, rows, decision))

  return (
    <>
      <Work
        head={
          <WorkHead of={bench.formula.name} title={m.review_entry()}>
            <VerdictLine
              verdict={verdict}
              onGo={(about) => {
                if (about !== 'parameters') setFoot(about)
              }}
            />
            <TrialKey onOpen={() => setTrying(true)} />
          </WorkHead>
        }
        footLabel={m.workbench_foot()}
        foot={
          <>
            <PanelHead
              label={m.workbench_foot()}
              on={foot}
              onTab={setFoot}
              tabs={[
                {
                  key: 'examples',
                  label: m.editor_tests(),
                  count: takenExamples(rows, choices).length,
                  ...(failing > 0 ? { tone: 'bad' } : {}),
                },
                {
                  key: 'problems',
                  label: m.problems_title(),
                  ...(problems.length === 0 ? {} : { count: problems.length }),
                  ...(errors > 0 ? { tone: 'bad' } : problems.length > 0 ? { tone: 'warn' } : {}),
                },
              ]}
            >
              {foot === 'examples' && open && (
                <>
                  <button
                    type="button"
                    data-testid="formula-review-all"
                    disabled={deciding.saving}
                    onClick={() => all('accepted')}
                    {...stylex.props(styles.text)}
                  >
                    {m.review_takeAll()}
                  </button>
                  <button
                    type="button"
                    data-testid="formula-review-none"
                    disabled={deciding.saving}
                    onClick={() => all('rejected')}
                    {...stylex.props(styles.text)}
                  >
                    {m.review_leaveAll()}
                  </button>
                </>
              )}
            </PanelHead>
            {foot === 'problems' ? (
              <ProblemList compilation={compilation} problems={problems} />
            ) : (
              <ReviewTable
                table={`formula-${bench.formula.id}`}
                review={review}
                marked={marked}
                lit={bench.lit}
                locked={deciding.saving}
              />
            )}
          </>
        }
        sideLabel={m.editor_tryTitle()}
        side={<TrialPanel trial={trial} marked={marked} lit={bench.lit} onLit={bench.onLit} />}
        decide={
          <DecideBar
            title={title}
            counts={countWords(waiting)}
            appliable={appliable}
            why={verdict.words}
            deciding={deciding}
          />
        }
      >
        <div data-testid="formula-review-code" {...stylex.props(styles.body)}>
          {(changes.parameters.length > 0 || changes.reordered) &&
            inputOrder(base.parameters).length > 0 && (
              <div {...stylex.props(styles.parameters)}>
                <ParameterChangeRows changes={changes.parameters} />
                {changes.reordered && (
                  <p {...stylex.props(styles.same)}>{m.review_parametersReordered()}</p>
                )}
              </div>
            )}
          {base.source === formula.source ? (
            <p {...stylex.props(styles.same)}>{m.review_noCodeChange()}</p>
          ) : (
            <CodeDiff
              before={base.source}
              after={formula.source}
              language={bench.formula.draft.language}
              label={m.review_codeChanges()}
            />
          )}
        </div>
      </Work>
      <TrialSheet open={trying} trial={trial} marked={marked} onClose={() => setTrying(false)} />
    </>
  )
}

function DecideBar({
  title,
  counts,
  appliable,
  why,
  deciding: { saving, stale, onApply, onClose, onRedo },
}: {
  readonly title: string
  readonly counts: readonly string[]
  readonly appliable: boolean
  /** what stands in the way, while something does */
  readonly why: string
  readonly deciding: Deciding
}) {
  return (
    <div
      role="group"
      aria-label={title}
      data-testid="formula-review-actions"
      {...stylex.props(styles.decide)}
    >
      <SparkleIcon aria-hidden {...stylex.props(generated.mark, styles.mark)} />
      <b title={title} {...stylex.props(generated.ink, styles.title)}>
        {title}
      </b>
      {stale ? (
        <span {...stylex.props(styles.counts, styles.moved)}>{why}</span>
      ) : (
        <span {...stylex.props(styles.counts)}>
          {counts.map((words) => (
            <span key={words}>{words}</span>
          ))}
        </span>
      )}
      <span {...stylex.props(styles.spring)} />
      <Button
        variant="outline"
        size="lg"
        data-testid="formula-review-discard"
        disabled={saving}
        onClick={onClose}
      >
        {m.review_close()}
      </Button>
      {stale ? (
        <Button size="lg" data-testid="formula-review-redo" onClick={onRedo}>
          {m.review_redo()}
        </Button>
      ) : (
        <Hinted hint={appliable ? null : why}>
          <Button
            size="lg"
            data-testid="formula-review-apply"
            disabled={!appliable}
            onClick={onApply}
            className={stylex.props(styles.apply).className}
          >
            {saving ? m.editor_draftSaving() : m.review_saveNow()}
          </Button>
        </Hinted>
      )}
    </div>
  )
}
