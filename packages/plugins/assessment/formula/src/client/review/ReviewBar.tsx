import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'

import { ToneDot, type Tone } from '../WorkbenchLayout.tsx'
import { MOST_EXAMPLES, appliedTests } from './candidate-review.ts'
import { tallyOf } from './ReviewExamples.tsx'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// The line a proposal under review stands on, at the foot of the workbench
// where the line to a publication stands otherwise: what the proposal is
// called, the first thing between it and the editor, and the two things the
// author can do with it. It wears the standing colour of something waiting,
// so the workbench does not read as the draft while a proposal is up.

const styles = stylex.create({
  bar: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingBlock: 8,
    paddingInline: { default: 20, [breakpoints.phone]: layout.pageGutter },
    borderTopWidth: 2,
    borderTopStyle: 'solid',
    borderTopColor: tokens.warning,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.background})`,
    fontSize: 12.5,
  },
  barPhone: { flexDirection: 'column', alignItems: 'stretch', gap: 8, paddingBottom: 14 },
  state: { display: 'flex', minWidth: 0, flexGrow: 1, alignItems: 'center', gap: 8 },
  label: {
    flexShrink: 0,
    fontWeight: 600,
    color: tokens.warningForeground,
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  spinner: { width: 12, height: 12, flexShrink: 0 },
  link: {
    flexShrink: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: tokens.foreground,
    fontFamily: 'inherit',
    fontSize: 12.5,
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  actions: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8 },
  actionsPhone: { justifyContent: 'flex-end' },
})

/** where a review stands: the first thing between the proposal and the editor */
export interface ReviewStanding {
  readonly state:
    | 'busy'
    | 'trying'
    | 'unavailable'
    | 'refused'
    | 'archived'
    | 'pending'
    | 'too-many'
    | 'moved'
    | 'failing'
    | 'ready'
  readonly tone: Tone
  readonly words: string
  /** whether the proposal can go into the editor as it stands */
  readonly appliable: boolean
}

export const standingOf = (
  review: CandidateReview,
  editor: { readonly moved: boolean; readonly archived: boolean },
): ReviewStanding => {
  const trial = review.trial
  if (review.proposal.busy !== undefined) {
    return { state: 'busy', tone: 'working', words: review.proposal.busy, appliable: false }
  }
  if (trial.state === 'running') {
    return { state: 'trying', tone: 'working', words: m.review_trying(), appliable: false }
  }
  if (trial.state === 'unavailable') {
    return {
      state: 'unavailable',
      tone: 'warn',
      words: m.error_compileUnavailable(),
      appliable: false,
    }
  }
  if (trial.state === 'refused') {
    return { state: 'refused', tone: 'bad', words: m.review_refusedHeld(), appliable: false }
  }
  if (editor.archived) {
    return { state: 'archived', tone: 'quiet', words: m.error_functionArchived(), appliable: false }
  }
  if (review.pending > 0) {
    return {
      state: 'pending',
      tone: 'warn',
      words: m.review_pending({ count: review.pending }),
      appliable: false,
    }
  }
  const total = appliedTests(review.rows, review.choices).length
  if (total > MOST_EXAMPLES) {
    return {
      state: 'too-many',
      tone: 'bad',
      words: m.review_tooMany({ count: total, most: MOST_EXAMPLES }),
      appliable: false,
    }
  }
  if (editor.moved) {
    return { state: 'moved', tone: 'warn', words: m.review_moved(), appliable: true }
  }
  const tally = tallyOf(review)
  if (tally.failed + tally.unfit > 0) {
    return {
      state: 'failing',
      tone: 'warn',
      words: m.review_failing({ count: tally.failed + tally.unfit }),
      appliable: true,
    }
  }
  return {
    state: 'ready',
    tone: 'good',
    words: tally.tried === 0 ? m.review_readyBare() : m.review_ready({ count: tally.tried }),
    appliable: true,
  }
}

export function ReviewBar({
  review,
  standing,
  narrow,
  onApply,
  onDiscard,
  onSee,
}: {
  readonly review: CandidateReview
  readonly standing: ReviewStanding
  readonly narrow: boolean
  readonly onApply: () => void
  readonly onDiscard: () => void
  /** leads to where the thing in the way can be read: the examples or the compiler's findings */
  readonly onSee: (where: 'examples' | 'compile') => void
}) {
  const { state } = standing
  const action =
    state === 'unavailable' ? (
      <button type="button" onClick={review.retry} {...stylex.props(styles.link)}>
        {m.review_retry()}
      </button>
    ) : state === 'refused' ? (
      <button type="button" onClick={() => onSee('compile')} {...stylex.props(styles.link)}>
        {m.editor_seeProblems()}
      </button>
    ) : state === 'pending' || state === 'too-many' || state === 'failing' ? (
      <button
        type="button"
        data-testid="formula-review-see"
        onClick={() => onSee('examples')}
        {...stylex.props(styles.link)}
      >
        {m.editor_goExamples()}
      </button>
    ) : null
  return (
    <div
      role="group"
      aria-label={review.proposal.title}
      data-testid="formula-review-bar"
      data-state={state}
      {...stylex.props(styles.bar, narrow && styles.barPhone)}
    >
      <div {...stylex.props(styles.state)}>
        <span {...stylex.props(styles.label)}>{review.proposal.title}</span>
        {standing.tone === 'working' ? (
          <Spinner aria-hidden xstyle={styles.spinner} />
        ) : (
          <ToneDot tone={standing.tone} />
        )}
        <span role="status" {...stylex.props(styles.words)} title={standing.words}>
          {standing.words}
        </span>
        {action}
      </div>
      <div {...stylex.props(styles.actions, narrow && styles.actionsPhone)}>
        <Button variant="ghost" size="sm" data-testid="formula-review-discard" onClick={onDiscard}>
          {m.review_discard()}
        </Button>
        <Button
          size="sm"
          data-testid="formula-review-apply"
          disabled={!standing.appliable}
          onClick={onApply}
        >
          {m.review_apply()}
        </Button>
      </div>
    </div>
  )
}
