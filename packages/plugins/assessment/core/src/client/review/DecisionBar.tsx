import * as stylex from '@stylexjs/stylex'
import { CheckIcon, CornerUpLeftIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Message } from '@qualy/i18n-contract'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@qualy/ui/tooltip'
import * as m from '#messages'
import { FineHint } from './hint.tsx'
import type { ReviewDto } from './model.ts'
import { useFinePointer } from './pointer.ts'

// The bar a round is acted on from: the ways to settle it, each with its key.

// The workbench: one submission a screen, walked in a run.
//
// Everything said before this round sits on top so it needs no scrolling,
// the filing and its materials follow, and what the question is worth stands
// beside them. Letters choose a decision, ⌘↵ stages it, and for five seconds
// it can be taken back; then it is submitted and the next one is already on
// screen. Sending back and escalating each carry a word, so they open their
// dialog instead of arming silently.

// The decision surface's own styles; the reading workbench around it keeps
// its utility classes until its own migration pass.
const lg = '@media (min-width: 1024px)'

/** a pointer that is not fine (hint.tsx) */
const COARSE = '@media not all and (pointer: fine)'

const styles = stylex.create({
  decisionFooter: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: {
      default: 12,
      [lg]: 16,
    },
    paddingTop: {
      default: 10,
      [lg]: 12,
    },
    paddingBottom: {
      default: 'max(0.625rem, env(safe-area-inset-bottom))',
      [lg]: 12,
    },
  },
  decisionRow: {
    display: {
      default: 'flex',
      [breakpoints.phone]: 'grid',
    },
    gridTemplateColumns: {
      default: null,
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  decisionSpacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    display: {
      default: 'block',
      [breakpoints.phone]: 'none',
    },
  },
  phoneRouting: {
    height: {
      default: null,
      [breakpoints.phone]: 36,
    },
    width: {
      default: null,
      [breakpoints.phone]: '100%',
    },
  },
  phoneVerdict: {
    height: {
      default: null,
      [breakpoints.phone]: 44,
    },
    width: {
      default: null,
      [breakpoints.phone]: '100%',
    },
    fontSize: {
      default: null,
      [breakpoints.phone]: 15,
    },
  },
  // the verdict keys wear their standing colours, mixed over the scheme's
  // own ground so both modes read them
  rejectKey: {
    borderColor: `color-mix(in oklab, ${tokens.danger} 30%, ${tokens.background})`,
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.danger} 10%, ${tokens.background})`,
      ':hover': `color-mix(in oklab, ${tokens.danger} 18%, ${tokens.background})`,
    },
    color: {
      default: tokens.danger,
      ':hover': tokens.danger,
    },
  },
  approveKey: {
    borderColor: `color-mix(in oklab, ${tokens.success} 35%, ${tokens.background})`,
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.success} 12%, ${tokens.background})`,
      ':hover': `color-mix(in oklab, ${tokens.success} 20%, ${tokens.background})`,
    },
    color: {
      default: tokens.successForeground,
      ':hover': tokens.successForeground,
    },
  },
  /**
   * How the decision keys sit under a thumb: taller, sharing the row's full
   * width, and squared off from the buttons' own pill - at 13px in a 44px
   * capsule the words rattled around in the middle of their key. The shape
   * follows the pointer, never the window: a width rule here meant a desktop
   * window dragged narrower watched the keys grow mid-drag.
   */
  // a key under a thumb, wherever the pointer is not fine: said in the
  // stylesheet, so a page a server drew sizes it for the hand that has it
  touchKey: {
    height: { default: null, [COARSE]: 44 },
    borderRadius: { default: null, [COARSE]: `calc(${tokens.radiusLg} + 4px)` },
    paddingInline: { default: null, [COARSE]: 12 },
    fontSize: { default: null, [COARSE]: 13 },
  },
  blockedKey: {
    pointerEvents: 'auto',
    opacity: 0.45,
    backgroundColor: {
      default: null,
      ':hover': 'transparent',
    },
    transform: {
      default: null,
      ':active': 'translateY(0)',
    },
  },
  // a span, because a key that ignores the pointer cannot answer the hover
  // that asks about it; it inherits the key's growth so wrapping for the
  // tooltip never changes the row
  keySeat: {
    display: 'inline-flex',
  },
})

/** the word box and the four choices; only ⌘↵ ever submits */
export function DecisionBar({
  review,
  onDialog,
}: {
  review: ReviewDto
  onDialog: (next: 'approve' | 'reject' | 'escalate' | 'supplement') => void
}) {
  // What each word will do from here, told on hover. The server says
  // whether an approval or a rejection said here concludes the round: in
  // the middle of the escalation route both are opinions the next step
  // reads, and escalating climbs without one; the ordinary route hands an
  // approval on until its last step.
  const onLadder = review.chain.route === 'escalation'
  // a round revisiting a result - an appeal, a re-examination - concludes
  // on the result itself: a refusal there may take an approval away, and
  // is never an invitation to file again
  const revisiting = revisitsResult(review)
  const approveTip = review.actions.approvalConcludes
    ? revisiting
      ? m.review_tipApproveRevisit
      : m.review_tipApprove
    : onLadder
      ? m.review_tipApproveOpinion
      : m.review_tipApproveMid
  const rejectTip = !review.actions.rejectionReturns
    ? m.review_tipRejectMid
    : revisiting
      ? m.review_tipRejectRevisit
      : m.review_tipReject

  return (
    <footer
      data-testid="decision-bar"
      {...stylex.props(styles.decisionFooter)}
      data-revisits={String(revisiting)}
    >
      {/* All four acts, always: a workbench whose buttons come and go has no
          stable map, and "why can I not escalate this one" is a question a
          missing button cannot answer. What varies is availability, and a
          blocked act carries its reason.

          Two groups, not four equals: escalating and asking for material
          change the path, rejecting and approving conclude this sitting. A
          wide bar seats them left and right of a spacer; on a phone the
          spacer becomes a line break, so the routing pair sits compact over
          a full-width verdict row - never a 2x2 grid, which reads as a
          keypad and ranks nothing. One container either way, because two
          renderings of the same key is two answers to "the" reject button. */}
      {/* A 2x2 matrix on a phone: both rows filled edge to edge, the
          routing pair above in a lighter register, the verdicts below
          taller and heavier - four half-width keys, no stray blank. On
          anything wider, the same one row as always. */}
      <div {...stylex.props(styles.decisionRow)}>
        <ActionKey
          act="escalate"
          offer={review.actions.escalate}
          label={m.review_escalate()}
          kbd="E"
          why={(onLadder ? m.review_tipEscalateMid : m.review_tipEscalate)()}
          xstyle={styles.phoneRouting}
          onPress={() => onDialog('escalate')}
        />
        <ActionKey
          act="supplement"
          offer={review.actions.supplement}
          label={m.review_supplementAsk()}
          kbd="S"
          why={m.review_tipSupplement()}
          xstyle={styles.phoneRouting}
          onPress={() => onDialog('supplement')}
        />
        <span aria-hidden {...stylex.props(styles.decisionSpacer)} />
        <ActionKey
          act="reject"
          offer={review.actions.reject}
          label={m.review_reject()}
          icon={<CornerUpLeftIcon aria-hidden />}
          kbd="R"
          why={rejectTip()}
          concludes={review.actions.rejectionReturns}
          xstyle={[styles.rejectKey, styles.phoneVerdict]}
          kbdClassName="bg-[color-mix(in_oklab,var(--q-danger)_12%,transparent)] text-[var(--q-danger)]"
          onPress={() => onDialog('reject')}
        />
        <ActionKey
          act="approve"
          offer={review.actions.approve}
          label={m.review_approve()}
          icon={<CheckIcon aria-hidden />}
          kbd="A"
          why={approveTip()}
          concludes={review.actions.approvalConcludes}
          xstyle={[styles.approveKey, styles.phoneVerdict]}
          kbdClassName="bg-[color-mix(in_oklab,var(--q-success)_12%,transparent)] text-[var(--q-success-foreground)]"
          onPress={() => onDialog('approve')}
        />
      </div>
    </footer>
  )
}

/**
 * One act of the bar: offered, or standing with its reason.
 *
 * Blocked is not gone and not dead. Beside a keyboard the reason hangs on
 * hover, on the disabled key itself; under a thumb there is no hover, so
 * the key stays pressable and a press answers with the reason instead of
 * the act - a grey key that never says why is a wall, not a control.
 */
function ActionKey({
  act,
  offer,
  label,
  kbd,
  why,
  icon,
  xstyle,
  kbdClassName,
  concludes,
  onPress,
}: {
  act: 'approve' | 'reject' | 'escalate' | 'supplement'
  offer: ReviewDto['actions']['approve']
  label: string
  kbd: string
  /** what the act will do, told on hover while it is offered */
  why: string
  /** whether the verdict said here concludes the round, for a verdict key */
  concludes?: boolean
  /** the act's glyph, in the key's own ink */
  icon?: ReactNode
  xstyle?: stylex.StyleXStyles | readonly stylex.StyleXStyles[]
  kbdClassName?: string
  onPress: () => void
}) {
  const fine = useFinePointer()
  const blocked = offer.state !== 'available'
  const because = blocked ? actionBlockedMessage(offer.reason)() : why
  const key = (
    <Button
      variant="outline"
      data-testid={`act-${act}`}
      data-offer={blocked ? 'blocked' : 'available'}
      // why it is not on offer, as the fact rather than the sentence
      data-blocked-reason={blocked ? offer.reason : undefined}
      data-concludes={concludes === undefined ? undefined : String(concludes)}
      aria-disabled={blocked || undefined}
      className={stylex.props(styles.touchKey, xstyle, blocked && styles.blockedKey).className}
      onClick={() => {
        if (!blocked) {
          onPress()
          return
        }
        // no hover under a thumb: the press itself asks "why not"
        if (!fine) toast.info(because)
      }}
    >
      {icon}
      {label}
      {fine && (
        <FineHint>
          <Kbd className={kbdClassName}>{kbd}</Kbd>
        </FineHint>
      )}
    </Button>
  )
  if (!fine) return key
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span {...stylex.props(styles.keySeat)}>{key}</span>
        </TooltipTrigger>
        <TooltipContent>{because}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

/** whether this round revisits a result rather than judging a filing for the first time */
const revisitsResult = (review: Pick<ReviewDto, 'events'>): boolean =>
  review.events.some((event) => event.kind === 'appealed' || event.kind === 'reopened')

/** the words for a blocked act, keyed by the server's stable reason codes */
const actionBlockedMessage = (reason: string | null): Message => {
  switch (reason) {
    case 'no-route':
      return m.review_blockedNoRoute
    case 'route-closed':
      return m.review_blockedRouteClosed
    case 'phase-closed':
      return m.review_blockedPhaseClosed
    case 'route-end':
      return m.review_blockedRouteEnd
    default:
      return m.review_blockedUnavailable
  }
}
