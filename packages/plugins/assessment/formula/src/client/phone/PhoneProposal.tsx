import * as stylex from '@stylexjs/stylex'
import { useMemo, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { FolioRise } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { SparkleIcon } from 'lucide-react'
import { CodeDiff } from '../code/CodeDiff.tsx'
import { ParameterChangeRows } from '../history/ChangesView.tsx'
import type { LanguageState } from '../language/use-language.ts'
import { languageClient } from '../language/use-language.ts'
import { choiceOf, decided, shownOf, takenExamples, written } from '../review/candidate-review.ts'
import { parameterChanges } from '../review/parameter-diff.ts'
import type { Deciding } from '../review/ProposalPlace.tsx'
import { markedOf } from '../review/proposal-words.ts'
import { rowOf } from '../review/review-row.tsx'
import { DecisionKeys } from '../review/ReviewTable.tsx'
import { failingOf, standingOf } from '../review/review-state.ts'
import { useCandidateReview, type Waiting } from '../review/use-candidate-review.ts'
import { TrialPanel } from '../trial/TrialPanel.tsx'
import { useTrial } from '../trial/use-trial.ts'
import type { Bench } from '../workbench/bench.ts'
import { problemsOf } from '../workbench/compile-state.ts'
import { ProblemList } from '../workbench/ProblemList.tsx'
import { ExampleSheet } from './ExampleSheet.tsx'
import { PhoneExamples } from './PhoneExamples.tsx'
import { PhoneFrame } from './PhoneFrame.tsx'
import { PhoneParameters } from './PhoneParameters.tsx'
import * as m from '#messages'

const styles = stylex.create({
  scroll: { minHeight: 0, flexGrow: 1, overflow: 'auto' },
  same: { margin: 0, padding: 16, fontSize: 14, color: tokens.mutedForeground },
  title: {
    display: 'flex',
    gridColumn: '1 / -1',
    minHeight: 30,
    alignItems: 'center',
    gap: 9,
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 600,
  },
  mark: { width: 18, height: 18, flexShrink: 0 },
  key: { height: 48, borderRadius: 10, fontSize: 16 },
  why: { fontWeight: 400, fontSize: 14, color: tokens.warningForeground },
  // the choice stands across the line, under what it is about
  choice: { flexGrow: 1 },
  foot: { display: 'contents' },
  two: {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 8,
  },
})

type Tab = 'code' | 'examples' | 'parameters' | 'trial'

/** what somebody proposes, read over and decided about in the hand */
export function PhoneProposal({
  bench,
  language,
  waiting,
  deciding,
  onBack,
}: {
  readonly bench: Bench
  readonly language: LanguageState
  readonly waiting: Waiting
  readonly deciding: Deciding
  /** back to the draft, with the proposal left as it is */
  readonly onBack: () => void
}) {
  const locale = useLocale()
  const review = useCandidateReview(waiting, language)
  const { proposal, rows, choices, onChoices, compilation } = review
  const { base, formula, title } = proposal
  const client = languageClient(language)
  const problems = useMemo(() => problemsOf(compilation, client), [compilation, client])
  const trial = useTrial({
    compilation,
    parameters: formula.parameters,
    locale,
    begins: bench.trial.drafts,
  })
  const [on, setOn] = useState<Tab>('code')
  const [faults, setFaults] = useState(false)
  const [sheet, setSheet] = useState<{ readonly open: boolean; readonly key: string | null }>({
    open: false,
    key: null,
  })
  const marked = useMemo(() => markedOf({ proposal }, locale), [proposal, locale])
  const changes = useMemo(
    () => parameterChanges(base.parameters, formula.parameters, locale),
    [base.parameters, formula.parameters, locale],
  )
  const { verdict, appliable } = standingOf(review, deciding)
  const opened = rows.findIndex(({ key }) => key === sheet.key)
  const row = rows[opened]
  const shown = row === undefined ? null : (shownOf(row, choices) ?? row.before)
  const example = row === undefined || shown === null ? null : { key: row.key, ...shown }
  return (
    <>
      <PhoneFrame<Tab>
        name={m.review_entry()}
        onBack={onBack}
        verdict={verdict}
        onVerdict={(about) => (about === 'problems' ? setFaults(true) : setOn(about))}
        on={on}
        onTab={setOn}
        tabs={[
          { key: 'code', label: m.editor_phoneSourceTab() },
          {
            key: 'examples',
            label: m.editor_tests(),
            count: takenExamples(rows, choices).length,
            bad: failingOf(review) > 0,
          },
          {
            key: 'parameters',
            label: m.parameters_label(),
            count: Object.keys(formula.parameters.properties).length,
          },
          { key: 'trial', label: m.editor_tryTitle() },
        ]}
        bare={on === 'trial'}
        foot={
          <div data-testid="formula-review-actions" {...stylex.props(styles.foot)}>
            <span {...stylex.props(styles.title)}>
              <SparkleIcon aria-hidden {...stylex.props(generated.mark, styles.mark)} />
              {appliable ? (
                <span {...stylex.props(generated.ink)}>{title}</span>
              ) : (
                <span {...stylex.props(styles.why)}>{verdict.words}</span>
              )}
            </span>
            <span {...stylex.props(styles.two)}>
              <Button
                variant="outline"
                data-testid="formula-review-discard"
                disabled={deciding.saving}
                onClick={deciding.onClose}
                className={stylex.props(styles.key).className}
              >
                {m.review_close()}
              </Button>
              {deciding.stale ? (
                <Button
                  data-testid="formula-review-redo"
                  onClick={deciding.onRedo}
                  className={stylex.props(styles.key).className}
                >
                  {m.review_redoShort()}
                </Button>
              ) : (
                <Button
                  data-testid="formula-review-apply"
                  disabled={!appliable}
                  onClick={deciding.onApply}
                  className={stylex.props(styles.key).className}
                >
                  {deciding.saving ? m.editor_draftSaving() : m.review_saveNow()}
                </Button>
              )}
            </span>
          </div>
        }
      >
        {on === 'trial' ? (
          <TrialPanel trial={trial} marked={marked} lit={null} titled={false} phone />
        ) : on === 'parameters' ? (
          <PhoneParameters parameters={formula.parameters} marked={marked} />
        ) : on === 'examples' ? (
          <PhoneExamples
            onOpen={(key) => setSheet({ open: true, key })}
            rows={rows.map((one, index) => {
              const decision = choiceOf(one, choices)
              const { writable: _writable, ...drawn } = rowOf(review, one, index)
              return {
                ...drawn,
                ...(decision === null
                  ? {}
                  : {
                      under: (
                        <span {...stylex.props(styles.choice)}>
                          <DecisionKeys
                            name={drawn.example.name}
                            decision={decision}
                            locked={deciding.saving}
                            wide
                            onDecide={(next) => {
                              onChoices((now) => decided(now, one, next))
                              // writing it oneself is what was asked for
                              if (next === 'custom') setSheet({ open: true, key: one.key })
                            }}
                          />
                        </span>
                      ),
                    }),
              }
            })}
          />
        ) : (
          <div data-testid="formula-review-code" {...stylex.props(styles.scroll)}>
            <ParameterChangeRows changes={changes.parameters} />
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
        )}
      </PhoneFrame>
      <ExampleSheet
        open={sheet.open}
        parameters={formula.parameters}
        example={example}
        index={opened}
        tried={row === undefined ? undefined : review.tried.get(row.key)}
        writable={row !== undefined && choiceOf(row, choices) === 'custom' && !deciding.saving}
        acts={{}}
        onChange={({ key, ...next }) => onChoices((now) => written(now, key, next))}
        onClose={() => setSheet((now) => ({ ...now, open: false }))}
      />
      <FolioRise
        open={faults}
        title={m.problems_title()}
        short
        flush
        onClose={() => setFaults(false)}
      >
        <ProblemList compilation={compilation} problems={problems} phone />
      </FolioRise>
    </>
  )
}
