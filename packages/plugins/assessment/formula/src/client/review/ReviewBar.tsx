import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'

import { ToneDot } from '../WorkbenchLayout.tsx'
import type { ReviewStanding } from './review-state.ts'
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
