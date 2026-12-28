import { useCallback, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { WordedDecision } from '../decide/worded.ts'
import type { ReviewDto } from '../dto.ts'
import { DecisionWindow, WhatFollows } from './DecisionWindow.tsx'
import { type OfferedReason, ReasonList } from './ReasonList.tsx'
import { recheckSteps, stageWord } from './route.ts'
import type { Quote } from './hint-words.ts'
import type { WindowSpot } from './use-spot.ts'
import { Words } from './Words.tsx'
import * as m from '#messages'

// Handing a claim on to be judged by others: why, what they should look into,
// and the steps it goes through from here.

const styles = stylex.create({
  title: { fontWeight: 500 },
  steps: { listStyle: 'none', margin: 0, marginBlockStart: 8, padding: 0 },
  step: { position: 'relative', minHeight: 34, paddingInlineStart: 32 },
  line: {
    position: 'absolute',
    insetInlineStart: 10.25,
    insetBlockStart: 23,
    insetBlockEnd: -1,
    width: 1.5,
    backgroundColor: tokens.border,
  },
  number: {
    position: 'absolute',
    insetInlineStart: 0,
    insetBlockStart: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    boxShadow: `inset 0 0 0 1.5px ${tokens.border}`,
    fontSize: 12,
    lineHeight: '22px',
    textAlign: 'center',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export function RaiseWindow({
  review,
  reasons,
  held,
  about,
  quotes,
  spot,
  onClose,
  onConfirm,
}: {
  review: ReviewDto
  reasons: readonly OfferedReason[]
  held: WordedDecision | undefined
  about: string
  quotes: readonly Quote[]
  spot: WindowSpot
  onClose: () => void
  onConfirm: (decision: WordedDecision) => void
}) {
  const listed = useList()
  const [reasonId, setReasonId] = useState(held?.reasonId ?? '')
  const [comment, setComment] = useState(held?.comment ?? '')
  const box = useRef<HTMLTextAreaElement | null>(null)
  const list = useRef<HTMLFieldSetElement | null>(null)
  const reason = reasons.some((one) => one.id === reasonId) ? reasonId : ''
  const write = useCallback(() => box.current?.focus(), [])
  // a reason that is there already leaves only the words to write
  const first = reasons.length === 0 || reason !== '' ? () => box.current : undefined
  const owed = () =>
    reasons.length > 0 && reason === '' ? list.current?.querySelector('input') : box.current
  // from within the recheck it goes to the steps after this one
  const here =
    review.chain.route === 'escalation'
      ? review.chain.escalation.find((stage) => stage.id === review.chain.stageId)?.index
      : undefined
  const steps = recheckSteps(review).filter((stage) => here === undefined || stage.index > here)
  return (
    <DecisionWindow
      act="escalate"
      title={m.bench_raise()}
      about={about}
      confirm={m.bench_raise()}
      ready={comment.trim() !== '' && (reasons.length === 0 || reason !== '')}
      spot={spot}
      first={first}
      owed={owed}
      onClose={onClose}
      onConfirm={() =>
        onConfirm({ ...(reason === '' ? {} : { reasonId: reason }), comment: comment.trim() })
      }
    >
      <ReasonList
        reasons={reasons}
        value={reason}
        listRef={list}
        onChange={setReasonId}
        onPicked={write}
      />
      <Words
        required
        label={m.bench_raiseWhat()}
        hint={m.bench_raiseHint()}
        seenBy={m.bench_seenByReviewers()}
        quotes={quotes}
        boxRef={box}
        value={comment}
        onChange={setComment}
      />
      {steps.length > 0 && (
        <div>
          <div {...stylex.props(styles.title)}>{m.bench_raiseSteps()}</div>
          <ol {...stylex.props(styles.steps)}>
            {steps.map((stage, index) => (
              <li key={stage.id} {...stylex.props(styles.step)}>
                {index < steps.length - 1 && <span aria-hidden {...stylex.props(styles.line)} />}
                <span aria-hidden {...stylex.props(styles.number)}>
                  {index + 1}
                </span>
                {stageWord(stage, listed)}
              </li>
            ))}
          </ol>
        </div>
      )}
      <WhatFollows>{m.bench_raiseFollows()}</WhatFollows>
    </DecisionWindow>
  )
}
