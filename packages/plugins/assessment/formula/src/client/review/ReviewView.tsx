import * as stylex from '@stylexjs/stylex'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { useLocale } from '@qualy/web-i18n'
import { inputOrder } from '@qualy/value-schema'
import type { FormulaProposal, ProposedExample } from '../../surfaces.ts'
import { EditorArrival, LazyDiffViewer } from '../code/lazy-editors.ts'
import type { TakenProposal } from '../draft/use-saving.ts'
import { languageClient, type LanguageState } from '../language/use-language.ts'
import { CompilePanel, CopyProblems } from '../workbench/CompilePanel.tsx'
import { compileStateOf, compileTone, problemsOf } from '../workbench/compile-state.ts'
import { EditorWaiting } from '../workbench/EditorWaiting.tsx'
import { NewExampleDialog } from '../workbench/NewExampleDialog.tsx'
import { phoneStyles } from '../workbench/phone-styles.ts'
import { TryRunPanel } from '../workbench/TryRunPanel.tsx'
import { formulaMark, useTrial } from '../workbench/use-trial.ts'
import { WorkbenchLayout, type WorkbenchTab } from '../workbench/WorkbenchLayout.tsx'
import type { Tone } from '../workbench/workbench-parts.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { isEdited, takenExamples, type ReviewRow } from './candidate-review.ts'
import { parameterChanges } from './parameter-diff.ts'
import { ReviewFloat, ReviewFoot } from './ReviewActions.tsx'
import { ReviewExamples } from './ReviewExamples.tsx'
import { ReviewParameters } from './ReviewParameters.tsx'
import { standingOf, tallyOf } from './review-state.ts'
import { useCandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// What the workbench shows while a proposal is read over, in the places it
// shows the draft otherwise: the proposed source against the draft's where the
// editor is; its examples, its parameters and what the compiler makes of it
// where the draft's checks are; and the two things to do with the whole of it
// afloat over the foot of the page.

type ReviewTab = 'examples' | 'parameters' | 'compile'

/** keyed by the proposal: everything here is about one */
export function ReviewView({
  proposal,
  language,
  languageId,
  published,
  status,
  narrow,
  stale,
  saving,
  bar,
  notices,
  phoneTab,
  onPhoneTab,
  onApply,
  onDiscard,
}: {
  readonly proposal: FormulaProposal
  readonly language: LanguageState
  readonly languageId: string
  /** the source of the latest publication, to compare with instead */
  readonly published: string | undefined
  readonly status: 'active' | 'archived'
  readonly narrow: boolean
  /** the draft is not what the proposal was made from any more */
  readonly stale: boolean
  readonly saving: boolean
  readonly bar: ReactNode
  readonly notices: ReactNode
  readonly phoneTab: string
  readonly onPhoneTab: (tab: string) => void
  readonly onApply: (taken: Omit<TakenProposal, 'onSaved'>) => void
  readonly onDiscard: () => void
}) {
  const locale = useLocale()
  const review = useCandidateReview(proposal, language)
  const { compilation, rows, choices } = review
  const { base, formula, title } = proposal
  const client = languageClient(language)
  const code = { id: languageId, client }
  const [tab, setTab] = useState<ReviewTab>('examples')
  const [againstPublished, setAgainstPublished] = useState(false)
  const [reveal, setReveal] = useState<{
    readonly place: { readonly line: number; readonly column: number }
    readonly at: number
  }>()
  // the row its author is writing themselves; kept while the form closes
  const [writing, setWriting] = useState<{ open: boolean; row: ReviewRow } | null>(null)

  const problems = useMemo(() => problemsOf(compilation, client), [compilation, client])
  const compiled = compileStateOf(compilation)
  const tally = tallyOf(review)
  const standing = standingOf(review, { saving, stale, archived: status === 'archived' })
  const changes = parameterChanges(base.parameters, formula.parameters, locale)
  const trial = useTrial({
    compilation,
    parameters: formula.parameters,
    mark: formulaMark(formula.source, formula.parameters),
  })

  const compare = againstPublished ? published : undefined
  const source = (
    <EditorArrival fallback={<EditorWaiting />}>
      <LazyDiffViewer
        // its two texts are given once; the language colours them when it is here
        key={`${compare === undefined ? 'draft' : 'published'}/${client === null ? '' : code.id}`}
        language={code}
        original={compare ?? base.source}
        modified={formula.source}
        label={m.review_codeChanges()}
        badge={
          published === undefined ? null : (
            <Button size="sm" variant="ghost" onClick={() => setAgainstPublished((now) => !now)}>
              {(againstPublished ? m.compareDraft : m.comparePublished)()}
            </Button>
          )
        }
        {...(reveal === undefined ? {} : { reveal })}
      />
    </EditorArrival>
  )

  const examplesTone: Tone =
    compiled === 'working' || !tally.settled
      ? 'working'
      : tally.failing > 0
        ? 'bad'
        : compiled === 'passed' && rows.length > 0
          ? 'good'
          : 'quiet'
  const examples = (phone: boolean) => (
    <ReviewExamples
      review={review}
      narrow={phone}
      locked={saving}
      onEdit={(row) => setWriting({ open: true, row })}
    />
  )
  const tabs = (phone: boolean): readonly WorkbenchTab[] => [
    {
      value: 'examples',
      label: m.review_examplesTab(),
      tone: examplesTone,
      ...(tally.touched === 0 ? {} : { count: tally.touched }),
      content: phone ? (
        <div {...stylex.props(phoneStyles.part)}>{examples(true)}</div>
      ) : (
        examples(false)
      ),
    },
    {
      value: 'parameters',
      label: m.review_parametersTab(),
      tone: 'quiet',
      ...(changes.parameters.length === 0 || inputOrder(base.parameters).length === 0
        ? {}
        : { count: changes.parameters.length }),
      content: <ReviewParameters base={base} formula={formula} />,
    },
    {
      value: 'compile',
      label: m.report_diagnostics(),
      tone: compileTone(compiled),
      ...(problems.length === 0 ? {} : { count: problems.length }),
      content: (
        <CompilePanel
          compilation={compilation}
          problems={problems}
          afloat
          onPlace={(place) => {
            setReveal({ place, at: Date.now() })
            onPhoneTab('source')
          }}
        />
      ),
    },
  ]
  const tryRun = (phone: boolean) => (
    <TryRunPanel
      title={m.editor_tryTitle()}
      narrow={phone}
      note={
        <span data-testid="formula-review-try" {...stylex.props(w.paneNote)}>
          {m.review_showModified()}
        </span>
      }
      trial={trial}
      disabled={status === 'archived'}
    />
  )
  const phoneTabs: readonly WorkbenchTab[] = [
    {
      value: 'source',
      label: m.review_codeChanges(),
      content: (
        <div {...stylex.props(phoneStyles.part)}>
          <div {...stylex.props(phoneStyles.editor)}>{source}</div>
        </div>
      ),
    },
    { value: 'try', label: m.editor_tryTitle(), content: tryRun(true) },
    ...tabs(true),
  ]

  const deciding = {
    standing,
    stale,
    saving,
    onDiscard,
    onApply: () =>
      onApply({
        ref: proposal.ref,
        edited: isEdited(rows, choices),
        content: { ...formula, examples: takenExamples(rows, choices) },
      }),
  }
  // The form opens on what the author last wrote for the example, or else on
  // what the proposal would make of it - the nearest thing to an example the
  // proposed parameters take - and on the example as it was where the
  // proposal has none.
  const from: ProposedExample | null =
    writing === null
      ? null
      : (choices.edits[writing.row.key] ?? writing.row.after ?? writing.row.before)

  return (
    <WorkbenchLayout
      narrow={narrow}
      testId="formula-editor"
      status={status}
      bar={bar}
      notices={notices}
      source={source}
      tryRun={tryRun(false)}
      tryLabel={m.editor_tryTitle()}
      panelTabs={tabs(false)}
      panelTab={tab}
      onPanelTab={(next) => setTab(next as ReviewTab)}
      panelActions={tab === 'compile' ? <CopyProblems problems={problems} /> : null}
      panelLabel={m.editor_checks()}
      phoneTabs={phoneTabs}
      phoneTab={phoneTabs.some(({ value }) => value === phoneTab) ? phoneTab : 'source'}
      onPhoneTab={onPhoneTab}
      reviewing
      afloat={<ReviewFloat title={title} {...deciding} />}
      foot={<ReviewFoot {...deciding} />}
    >
      {from === null || writing === null ? null : (
        <NewExampleDialog
          open={writing.open}
          parameters={formula.parameters}
          initial={from}
          nameDefault={from.name}
          words={{ title: m.review_editExample(), confirm: m.review_editConfirm() }}
          onClose={() => setWriting({ ...writing, open: false })}
          onAdd={(written) => {
            review.edit(writing.row.key, written)
            setWriting({ ...writing, open: false })
          }}
          // one that is only proposed is rejected rather than removed
          {...(writing.row.before === null
            ? {}
            : {
                onRemove: () => {
                  review.edit(writing.row.key, null)
                  setWriting({ ...writing, open: false })
                },
              })}
        />
      )}
    </WorkbenchLayout>
  )
}
