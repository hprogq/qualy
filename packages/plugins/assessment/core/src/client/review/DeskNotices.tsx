import * as stylex from '@stylexjs/stylex'
import { InfoIcon } from 'lucide-react'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { reviewOutcomeMessage } from './events.ts'
import type { ReviewDto } from './model.ts'

// What the review desk says of a round nobody can act on here, in the place
// of the bar it would be acted on from.

const styles = stylex.create({
  readonlyBar: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 40%, transparent)`,
    paddingInline: 20,
    paddingBlock: 8,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  // the turn was lost mid-thought: the standing colour carries the fact,
  // mixed over the scheme's own ground
  goneBanner: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: `color-mix(in oklab, ${tokens.warning} 35%, ${tokens.background})`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, ${tokens.background})`,
    paddingInline: 20,
    paddingBlock: 12,
  },
  goneWords: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 2,
  },
  goneTitle: {
    fontSize: 14,
    fontWeight: 500,
    color: tokens.foreground,
  },
  goneBody: {
    fontSize: 13,
    lineHeight: 1.625,
    color: `color-mix(in oklab, ${tokens.foreground} 75%, transparent)`,
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  awaitingFoot: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: 20,
    paddingBlock: 12,
  },
  awaitingIcon: {
    width: 16,
    height: 16,
    flexShrink: 0,
    color: tokens.mutedForeground,
  },
  awaitingWords: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
  },
  awaitingTitle: {
    fontSize: 14,
    fontWeight: 500,
  },
  awaitingBody: {
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  outcomeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: 20,
    paddingBlock: 12,
  },
})

/**
 * A reader with no acts here - an administrator looking in, a reviewer whose
 * phase is closed - gets told the mode instead of a button-less mystery. The
 * requester of an open ask is not read-only: cancelling it is theirs.
 */
export function ReadOnlyNotice({ review }: { review: ReviewDto }) {
  const { canDecide, canCancelSupplement, canAnswerSupplement } = review.capabilities
  if (review.state === 'completed' || canDecide || canCancelSupplement || canAnswerSupplement) {
    return null
  }
  return (
    <p data-testid="review-readonly" {...stylex.props(styles.readonlyBar)}>
      {m.review_readOnly()}
    </p>
  )
}

/**
 * The turn was lost mid-thought - settled elsewhere, withdrawn, re-routed.
 * The workbench stays up with everything typed; only the ways to act are
 * shut, and the one way on is the reader's press, never an automatic jump
 * over words they may still want.
 */
export function LostTurnNotice({
  outcome,
  because,
  onNext,
  onQueue,
}: {
  outcome: ReviewDto['outcome']
  because: string
  /** to the next round waiting; undefined when this was the last one */
  onNext: (() => void) | undefined
  onQueue: () => void
}) {
  return (
    <div
      data-testid="review-gone"
      data-lost={outcome ?? 'unreadable'}
      {...stylex.props(styles.goneBanner)}
    >
      <div {...stylex.props(styles.goneWords)}>
        <p {...stylex.props(styles.goneTitle)}>{m.review_goneTitle()}</p>
        <p {...stylex.props(styles.goneBody)}>
          {because}
          {` ${m.review_goneKept()}`}
        </p>
      </div>
      <span {...stylex.props(styles.spacer)} />
      <Button size="sm" onClick={onNext ?? onQueue}>
        {onNext === undefined ? m.review_goneFinish() : m.review_goneNext()}
      </Button>
    </div>
  )
}

/** a round that waits for the participant to send what was asked for */
export function AwaitingFoot({
  review,
  withdrawing,
  onWithdraw,
}: {
  review: ReviewDto
  withdrawing: boolean
  onWithdraw: (requestId: string) => void
}) {
  const open = review.capabilities.canCancelSupplement
    ? review.supplements.find((one) => one.status === 'open')
    : undefined
  return (
    <footer {...stylex.props(styles.awaitingFoot)}>
      <InfoIcon aria-hidden className={stylex.props(styles.awaitingIcon).className} />
      <div {...stylex.props(styles.awaitingWords)}>
        <p {...stylex.props(styles.awaitingTitle)}>{m.supplement_waitingTitle()}</p>
        <p {...stylex.props(styles.awaitingBody)}>
          {m.supplement_waitingBody({ who: review.participantName })}
        </p>
      </div>
      <span {...stylex.props(styles.spacer)} />
      {open !== undefined && (
        <Button
          variant="outline"
          size="sm"
          disabled={withdrawing}
          onClick={() => onWithdraw(open.id)}
        >
          {m.supplement_withdraw()}
        </Button>
      )}
    </footer>
  )
}

/** a round that is over, and how it ended */
export function OutcomeFoot({ outcome }: { outcome: NonNullable<ReviewDto['outcome']> }) {
  return (
    <div {...stylex.props(styles.outcomeRow)}>
      <Badge variant="outline">{reviewOutcomeMessage(outcome)()}</Badge>
    </div>
  )
}
