import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import type { ReviewDto } from '../model.ts'
import { useFinePointer } from '../pointer.ts'
import { DecisionSheet } from './DecisionSheet.tsx'
import { type OfferedReason, ReasonPicker } from './ReasonPicker.tsx'
import { decideStyles, recognitionStyles } from './styles.ts'
import { type WordedDecision, WORDS_MAX } from './worded.ts'

// Handing a round up, with what is in doubt about it.

// The two decisions that carry a word: sending back, and escalating. Each
// dialog collects the word (and the picked reason when the batch configured
// a list), and hands one staged decision back to the workbench - the same
// undo window applies to these as to a plain approval.

/**
 * Each verdict key's resting ground, named once.
 *
 * Named because it is written twice - the solid wears it, and the lift has to
 * restate it - and two copies of a colour are two colours waiting to differ.
 */
const RESTING = {
  approve: `color-mix(in oklab, ${tokens.success} 80%, black)`,
  reject: `color-mix(in oklab, ${tokens.danger} 80%, black)`,
  escalate: `color-mix(in oklab, ${tokens.primary} 90%, transparent)`,
} as const

const styles = stylex.create({
  escalateSolid: {
    backgroundColor: RESTING.escalate,
  },
  escalateLift: {
    backgroundColor: {
      default: RESTING.escalate,
      ':hover': tokens.primary,
    },
  },
  frameTitle: {
    fontSize: 14,
    fontWeight: 500,
  },
  stageList: {
    display: 'flex',
    flexDirection: {
      default: 'row',
      [breakpoints.phone]: 'column',
    },
    gap: {
      default: 12,
      [breakpoints.phone]: 8,
    },
  },
  stage: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    alignItems: 'center',
    gap: 10,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 12,
    paddingBlock: 8,
  },
  stageLast: {
    borderColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
  },
  stageNo: {
    display: 'flex',
    width: 20,
    height: 20,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '9999px',
    fontSize: 10,
    fontVariantNumeric: 'tabular-nums',
  },
  stageNoLast: {
    backgroundColor: tokens.primary,
    color: tokens.primaryForeground,
  },
  stageNoIdle: {
    backgroundColor: tokens.surfaceMuted,
    color: tokens.mutedForeground,
  },
  stageName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
  },
})

/**
 * Escalating (1f): the picked reason, the word for whoever concludes it, and
 * where the round goes - the escalation route drawn stage by stage, its last
 * step marked as the one that decides.
 */
export function EscalateDialog({
  open,
  review,
  reasons,
  initial,
  onClose,
  onConfirm,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  review: ReviewDto
  reasons: readonly OfferedReason[]
  /** what the last attempt said, when it came back unsent */
  initial?: WordedDecision
  onClose: () => void
  onConfirm: (decision: WordedDecision) => void
}) {
  const fine = useFinePointer()
  const [reasonId, setReasonId] = useState(initial?.reasonId ?? '')
  const [comment, setComment] = useState(initial?.comment ?? '')
  const commentBox = useRef<HTMLTextAreaElement | null>(null)
  const stages = review.chain.escalation
  // a reason switched off since it was picked is not one any more
  const reason = reasons.some((one) => one.id === reasonId) ? reasonId : ''
  const ready = comment.trim() !== '' && (reasons.length === 0 || reason !== '')

  const confirm = () => {
    if (!ready) return
    onConfirm({ ...(reason === '' ? {} : { reasonId: reason }), comment: comment.trim() })
  }

  if (!fine) {
    return (
      <DecisionSheet
        open={open}
        title={m.review_escalate()}
        hint={m.review_escalateFoot()}
        slideLabel={m.review_slideEscalate()}
        waiting={m.review_sheetFillFirst()}
        ready={ready}
        onClose={onClose}
        onConfirm={confirm}
      >
        <ReasonPicker reasons={reasons} value={reason} onChange={setReasonId} />
        <Field
          required
          label={m.review_escalateCommentLabel()}
          hint={m.review_escalateCommentHint()}
        >
          {(id) => (
            <Textarea
              aria-required
              id={id}
              value={comment}
              rows={3}
              maxLength={WORDS_MAX}
              onChange={(event) => setComment(event.target.value)}
            />
          )}
        </Field>
      </DecisionSheet>
    )
  }

  return (
    <FormDialog
      open={open}
      restfulFocus={reasons.length > 0}
      size="wide"
      title={m.review_escalate()}
      description={m.review_escalateSubtitle({
        name: review.participantName,
        item: review.itemTitle,
      })}
      onClose={onClose}
      footer={
        <div {...stylex.props(decideStyles.footerRow)}>
          <p {...stylex.props(recognitionStyles.quietNote)}>{m.review_escalateFoot()}</p>
          <span {...stylex.props(decideStyles.spacer)} />
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
            <Kbd>Esc</Kbd>
          </Button>
          <Button
            disabled={!ready}
            className={stylex.props(styles.escalateSolid, ready && styles.escalateLift).className}
            onClick={confirm}
          >
            {m.review_escalate()}
            <Kbd className={stylex.props(decideStyles.onSolid).className}>⌘↵</Kbd>
          </Button>
        </div>
      }
    >
      <div
        {...stylex.props(decideStyles.panel)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            // the page listens for this chord too; one press is one act
            event.stopPropagation()
            confirm()
          }
        }}
      >
        <ReasonPicker
          reasons={reasons}
          value={reason}
          onChange={(next) => {
            setReasonId(next)
            commentBox.current?.focus()
          }}
        />
        <Field
          required
          label={m.review_escalateCommentLabel()}
          hint={m.review_escalateCommentHint()}
        >
          {(id) => (
            <Textarea
              aria-required
              id={id}
              ref={commentBox}
              value={comment}
              rows={3}
              maxLength={WORDS_MAX}
              // the same handover as the send-back: digits first, words next
              autoFocus={fine && reasons.length === 0}
              onChange={(event) => setComment(event.target.value)}
            />
          )}
        </Field>
        {stages.length > 0 && (
          <div {...stylex.props(decideStyles.frame)}>
            <p {...stylex.props(styles.frameTitle)}>{m.review_escalateFlow()}</p>
            <ol {...stylex.props(styles.stageList)}>
              {stages.map((stage, index) => {
                const last = index === stages.length - 1
                return (
                  <li key={stage.id} {...stylex.props(styles.stage, last && styles.stageLast)}>
                    <span
                      {...stylex.props(
                        styles.stageNo,
                        last ? styles.stageNoLast : styles.stageNoIdle,
                      )}
                    >
                      {index + 1}
                    </span>
                    {/* the administrator's name for the step where one
                        exists; the unit only as the fallback. What each step
                        may do is the same at every rung - any of them can
                        settle it - so the chain says the names and stops */}
                    <span {...stylex.props(styles.stageName)}>
                      {stage.label ?? stage.nodeName ?? m.review_stageSkipped()}
                    </span>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </div>
    </FormDialog>
  )
}
