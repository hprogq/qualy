import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { useState, type ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { validateValue } from '@qualy/value-schema/validate'
import { draftsFromStored, materializeField } from '@qualy/web-value-form/model'

import type { FormulaEditorTest } from '../../surfaces.ts'
import { EditorArrival, LazyFormulaDiffViewer } from '../lazy-editors.ts'
import { NewExampleDialog } from '../NewExampleDialog.tsx'
import { fieldIssueWords } from '../report-words.ts'
import type { Tone, WorkbenchGate, WorkbenchTab } from '../WorkbenchLayout.tsx'
import { workbenchStyles as w } from '../workbench-styles.ts'
import { choiceOf, decidedEarlier, type ReviewRow } from './candidate-review.ts'
import { ReviewFloat, ReviewFoot } from './ReviewActions.tsx'
import { ReviewCompile } from './ReviewCompile.tsx'
import { ReviewExamples } from './ReviewExamples.tsx'
import { ReviewParameters } from './ReviewParameters.tsx'
import {
  changesOf,
  findingsOf,
  scopeOf,
  standingOf,
  tallyOf,
  type ReviewStanding,
} from './review-state.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// What the workbench shows while a proposal is under review, in the places
// it shows the draft otherwise: the proposed source against what it was
// made from where the editor is; the proposal's examples, parameters and
// compile result where the draft's checks are; where it stands on the line
// at the foot, where the way to a publication stands otherwise; and the
// two things to do with the whole of it afloat over the foot of the page.
// All of it reads the one review.

const styles = stylex.create({
  loading: {
    display: 'flex',
    minHeight: 240,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  phoneExamples: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  phoneStrip: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
})

export type ReviewTab = 'examples' | 'parameters' | 'compile'

/** a place in the proposed source to bring into view */
export type Place = { readonly line: number; readonly column: number } | { readonly word: string }

export interface ReviewView {
  readonly standing: ReviewStanding
  /** the proposed source against what it was made from, in the editor's place */
  readonly source: ReactNode
  readonly panelTabs: readonly WorkbenchTab[]
  readonly panelTab: ReviewTab
  readonly onPanelTab: (tab: string) => void
  readonly panelActions: ReactNode
  /** the same parts as a phone's tabs, after the source and whatever stands beside it */
  readonly phoneTabs: readonly WorkbenchTab[]
  /** where the proposal stands, on the line at the foot of either width */
  readonly gate: WorkbenchGate
  /** the two decisions, afloat over the foot of a desk's workbench */
  readonly afloat: ReactNode
  /** the same two at the foot of a phone */
  readonly foot: ReactNode
  readonly dialogs: ReactNode
}

export const useReviewView = (input: {
  readonly review: CandidateReview | null
  readonly releaseSource: string | undefined
  readonly narrow: boolean
  /** the mark of whoever put the proposal up */
  readonly mark?: 'sparkles' | undefined
  /** the editor no longer holds what the proposal was made from */
  readonly moved: boolean
  readonly stale: boolean
  readonly saving: boolean
  readonly archived: boolean
  readonly onApply: () => void
  readonly onDiscard: () => void
  /** a phone shows one part at a time: the one showing, and the way to turn to another */
  readonly phoneTab: string
  readonly onPhoneTab: (tab: string) => void
}): ReviewView | null => {
  const { review, narrow } = input
  const locale = useLocale()
  const [tab, setTab] = useState<ReviewTab>('examples')
  const [reveal, setReveal] = useState<{
    readonly ref: string
    readonly place: Place
    readonly at: number
  }>()
  // the row its author is writing themselves, and what the form opens on
  const [edited, setEditing] = useState<{
    readonly ref: string
    readonly row: ReviewRow
    readonly from: FormulaEditorTest
  } | null>(null)
  const [published, setPublished] = useState<string>()
  if (review === null) return null
  const showPublished =
    !!review.proposal.comparePublished &&
    input.releaseSource !== undefined &&
    published === review.proposal.ref
  const editing = edited?.ref === review.proposal.ref ? edited : null

  const save = !!review.proposal.saveFrom
  const redo = save && input.stale ? input.onDiscard : undefined
  const standing = input.saving
    ? {
        state: 'busy' as const,
        tone: 'working' as const,
        words: m.editor_draftSaving(),
        appliable: false,
      }
    : standingOf(review, input)
  const scope = { ...scopeOf(review), save }
  const tally = tallyOf(review)
  const changes = changesOf(review, locale)
  const findings = findingsOf(review)
  const contract = 'contract' in review.trial ? (review.trial.contract ?? null) : null

  const see = (where: ReviewTab) => {
    setTab(where)
    input.onPhoneTab(where)
  }
  const show = (place: Place) => {
    setReveal({ ref: review.proposal.ref, place, at: Date.now() })
    input.onPhoneTab('source')
  }

  const source = (
    <EditorArrival
      fallback={
        <div role="status" {...stylex.props(styles.loading)}>
          <Spinner aria-hidden />
          <span>{m.editor_loading()}</span>
        </div>
      }
    >
      <LazyFormulaDiffViewer
        key={review.proposal.ref}
        original={showPublished ? input.releaseSource : review.proposal.base.source}
        modified={review.proposal.source}
        label={m.review_codeChanges()}
        badge={
          review.proposal.comparePublished && input.releaseSource !== undefined ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setPublished(showPublished ? undefined : review.proposal.ref)}
            >
              {showPublished ? m.compareDraft() : m.comparePublished()}
            </Button>
          ) : (
            <span {...stylex.props(w.standing, w.standingProposal)}>{review.proposal.title}</span>
          )
        }
        {...(reveal?.ref !== review.proposal.ref ? {} : { reveal })}
      />
    </EditorArrival>
  )

  const examplesTone: Tone =
    review.trial.state === 'running'
      ? 'working'
      : review.pending > 0
        ? 'warn'
        : tally.failed > 0
          ? 'bad'
          : tally.unfit > 0
            ? 'warn'
            : review.trial.state === 'done' && tally.tried > 0
              ? 'good'
              : 'quiet'
  const compileTone: Tone =
    contract !== null
      ? 'good'
      : review.trial.state === 'running'
        ? 'working'
        : review.trial.state === 'refused'
          ? 'bad'
          : 'warn'

  // What the proposal says of the examples and still waits, accepted or
  // rejected at one press: the author's own act, theirs to change line by
  // line before anything goes in. What they decided already is not touched -
  // so the presses say they take the rest once anything is decided.
  const said = review.rows.filter((row) => row.kind !== 'keep' && !decidedEarlier(row))
  const waiting = said.filter((row) => choiceOf(row, review.choices) === 'pending').length
  const some = waiting < said.length
  const examplesActions =
    save || said.length === 0 ? null : (
      <>
        <Button
          variant="outline"
          size="xs"
          disabled={review.locked || waiting === 0}
          data-testid="formula-review-take-all"
          onClick={() => review.decideAll('accepted')}
        >
          {some ? m.review_takeRest({ count: waiting }) : m.review_takeAll()}
        </Button>
        <Button
          variant="outline"
          size="xs"
          disabled={review.locked || waiting === 0}
          data-testid="formula-review-leave-all"
          onClick={() => review.decideAll('rejected')}
        >
          {some ? m.review_leaveRest({ count: waiting }) : m.review_leaveAll()}
        </Button>
      </>
    )

  const examples = (phone: boolean) => (
    <ReviewExamples
      review={input.saving ? { ...review, locked: true } : review}
      narrow={phone}
      mark={input.mark}
      // The form opens on what the author last wrote for the example, or
      // else on what the proposal would make of it - the nearest thing to
      // an example the proposed parameters take, whatever the line shows
      // now - and on the example as it was where the proposal has none.
      onEdit={(row) => {
        const from = review.choices.edits[row.key] ?? row.proposed ?? row.kept
        if (from !== null) setEditing({ ref: review.proposal.ref, row, from })
      }}
    />
  )
  const parameters = <ReviewParameters review={review} onReveal={(word) => show({ word })} />
  const compile = <ReviewCompile review={review} onReveal={show} />

  const tabs = (phone: boolean): WorkbenchTab[] => [
    {
      value: 'examples',
      label: m.review_examplesTab(),
      tone: examplesTone,
      ...(tally.touched === 0 ? {} : { count: tally.touched }),
      content: phone ? (
        <div {...stylex.props(styles.phoneExamples)}>
          {examplesActions && (
            <div {...stylex.props(styles.phoneStrip)}>
              <span {...stylex.props(w.spring)} />
              {examplesActions}
            </div>
          )}
          {examples(true)}
        </div>
      ) : (
        examples(false)
      ),
    },
    {
      value: 'parameters',
      label: m.review_parametersTab(),
      tone: 'quiet',
      ...(changes === null || changes.parameters.length === 0
        ? {}
        : { count: changes.parameters.length }),
      content: parameters,
    },
    {
      value: 'compile',
      label: m.report_diagnostics(),
      tone: compileTone,
      ...(findings === 0 ? {} : { count: findings }),
      content: compile,
    },
  ]

  // the step that leads to what is in the way, where that is not already in
  // front of the reader: the panel's tab on a desk, the one part a phone shows
  const leadTo = (where: ReviewTab, words: string) =>
    (narrow ? input.phoneTab : tab) !== where ? (
      <button
        type="button"
        data-testid="formula-review-see"
        onClick={() => see(where)}
        {...stylex.props(w.quietAction)}
      >
        {words}
      </button>
    ) : null
  const lead =
    standing.state === 'unavailable' ? (
      <button type="button" onClick={review.retry} {...stylex.props(w.quietAction)}>
        {m.review_retry()}
      </button>
    ) : standing.state === 'refused' ? (
      leadTo('compile', m.editor_seeProblems())
    ) : standing.state === 'pending' ||
      standing.state === 'too-many' ||
      standing.state === 'failing' ? (
      leadTo('examples', m.editor_goExamples())
    ) : null

  /** what is wrong with an expectation under the proposed output, in words, or null */
  const expectedProblem = (expected: string): string | null => {
    if (contract === null || expected === '') return null
    const outcome = materializeField(contract.outputSchema, expected)
    if (outcome.kind === 'invalid') return fieldIssueWords(contract.outputSchema, outcome.reason)
    if (outcome.kind === 'empty') return null
    const wrong = validateValue(contract.outputSchema, outcome.value)
    return wrong.length === 0 ? null : fieldIssueWords(contract.outputSchema, wrong[0]!.reason)
  }

  return {
    standing,
    source,
    panelTabs: tabs(false),
    panelTab: tab,
    onPanelTab: (next) => setTab(next as ReviewTab),
    panelActions: tab === 'examples' ? examplesActions : null,
    phoneTabs: tabs(true),
    gate: {
      testId: 'formula-review-bar',
      state: standing.state,
      label: review.proposal.title,
      tone: standing.tone,
      words: standing.words,
      ...(lead === null ? {} : { action: lead }),
    },
    afloat: (
      <ReviewFloat
        title={review.proposal.title}
        mark={input.mark}
        standing={standing}
        redo={redo}
        saving={input.saving}
        scope={scope}
        onApply={input.onApply}
        onDiscard={input.onDiscard}
      />
    ),
    foot: (
      <ReviewFoot
        standing={standing}
        redo={redo}
        saving={input.saving}
        scope={scope}
        onApply={input.onApply}
        onDiscard={input.onDiscard}
      />
    ),
    dialogs: (
      <NewExampleDialog
        open={editing !== null && contract !== null}
        contract={contract}
        {...(editing === null || contract === null
          ? {}
          : {
              initial: {
                name: editing.from.name,
                drafts: draftsFromStored(contract.inputSchema, editing.from.input),
                expected: editing.from.expected,
              },
            })}
        words={{ title: m.review_editExample(), confirm: m.review_editConfirm() }}
        expectedProblem={expectedProblem}
        onClose={() => setEditing(null)}
        onAdd={(example) => {
          if (editing !== null) {
            review.edit(editing.row.key, {
              name: example.name,
              input: JSON.parse(example.inputText) as Record<string, unknown>,
              expected: example.expected,
            })
          }
          setEditing(null)
        }}
        // Only a fresh addition is rejected instead of removed.
        {...(editing === null || editing.row.kept === null
          ? {}
          : {
              onRemove: () => {
                review.edit(editing.row.key, null)
                setEditing(null)
              },
            })}
      />
    ),
  }
}
