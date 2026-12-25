import { type ReactNode, useCallback, useRef, useState } from 'react'
import type { WordedDecision } from '../decide/worded.ts'
import { DraftNote } from '../DraftNote.tsx'
import type { ReviewDto } from '../dto.ts'
import { type DraftReceipt, stageDraftId, useLocalDraft } from '../use-draft.ts'
import { DecisionWindow, WhatFollows } from './DecisionWindow.tsx'
import { type OfferedReason, ReasonList } from './ReasonList.tsx'
import { revisitOf } from './route.ts'
import { type Advice, adviceOf, adviceSent, adviceWrong, advisable } from './advice.ts'
import { AdviceList } from './AdviceList.tsx'
import type { WindowSpot } from './use-spot.ts'
import { Words } from './Words.tsx'
import * as m from '#messages'

// Not passing a claim: one of the round's reasons, what to put right in the
// reviewer's own words, and, where it goes back to whoever filed it, what
// single fields should say instead.

export function RefuseWindow({
  review,
  reasons,
  held,
  about,
  resubmits,
  spot,
  caution,
  onClose,
  onConfirm,
}: {
  review: ReviewDto
  reasons: readonly OfferedReason[]
  /** what the last attempt said, or what a button elsewhere filled in for this one */
  held: WordedDecision | undefined
  about: string
  /** the round takes claims in again at the moment */
  resubmits: boolean
  spot: WindowSpot
  caution?: ReactNode
  onClose: () => void
  onConfirm: (decision: WordedDecision, receipt?: Promise<DraftReceipt | null>) => void
}) {
  const [reasonId, setReasonId] = useState(held?.reasonId ?? '')
  const [comment, setComment] = useState(held?.comment ?? '')
  // advice goes to whoever filed it, so it is taken only where this refusal
  // reaches them: one that hands the claim on to another judge carries none
  const fields = review.actions.rejectionReturns ? advisable(review) : []
  const [advice, setAdvice] = useState<Advice>(() => adviceOf(review, held?.suggestedPayload))
  const box = useRef<HTMLTextAreaElement | null>(null)
  // a reason switched off since it was picked is not one any more
  const reason = reasons.some((one) => one.id === reasonId) ? reasonId : ''
  const wrong = adviceWrong(fields, advice)
  const ready = comment.trim() !== '' && (reasons.length === 0 || reason !== '') && !wrong
  const draft = useLocalDraft<{ reasonId: string; comment: string; suggested: Advice }>({
    id: stageDraftId(review.id, 'reject', review.chain),
    value: { reasonId, comment, suggested: advice },
    empty: (one) =>
      one.reasonId === '' && one.comment === '' && Object.keys(one.suggested).length === 0,
    onRestore: (one) => {
      setReasonId(one.reasonId)
      setComment(one.comment)
      setAdvice(one.suggested)
    },
  })
  const pick = useCallback((next: string) => {
    setReasonId(next)
    // picked, the next thing to do is to write
    box.current?.focus()
  }, [])
  const revisit = revisitOf(review)
  return (
    <DecisionWindow
      act="reject"
      title={(review.actions.rejectionReturns ? m.bench_refuse : m.bench_refuseDisagree)()}
      about={about}
      confirm={m.bench_refuse()}
      ready={ready}
      spot={spot}
      onClose={onClose}
      onConfirm={() =>
        onConfirm(
          {
            ...(reason === '' ? {} : { reasonId: reason }),
            comment: comment.trim(),
            ...adviceSent(review, fields, advice),
          },
          draft.snapshot(),
        )
      }
    >
      <DraftNote
        draft={draft}
        onDiscard={() => {
          setReasonId('')
          setComment('')
          setAdvice({})
        }}
      />
      {caution}
      <ReasonList reasons={reasons} value={reason} onChange={pick} />
      <Words
        required
        label={m.bench_opinion()}
        hint={m.bench_opinionHint()}
        rows={2}
        boxRef={box}
        value={comment}
        onChange={setComment}
      />
      {fields.length > 0 && (
        <AdviceList review={review} fields={fields} advice={advice} onChange={setAdvice} />
      )}
      <WhatFollows>
        {!review.actions.rejectionReturns
          ? m.bench_opinionGoesOn()
          : revisit !== null
            ? m.bench_refuseRevisit({ kind: revisit })
            : resubmits
              ? m.bench_refuseResubmits()
              : m.bench_refuseTold()}
      </WhatFollows>
    </DecisionWindow>
  )
}
