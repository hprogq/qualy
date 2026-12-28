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
import type { Quote } from './hint-words.ts'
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
  quotes,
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
  quotes: readonly Quote[]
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
  const list = useRef<HTMLFieldSetElement | null>(null)
  const advised = useRef<HTMLDivElement | null>(null)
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
  // picked, the next thing to do is to write
  const write = useCallback(() => box.current?.focus(), [])
  // a reason that is there already leaves only the words to write
  const first = reasons.length === 0 || reason !== '' ? () => box.current : undefined
  const owed = () =>
    reasons.length > 0 && reason === ''
      ? list.current?.querySelector('input')
      : comment.trim() === ''
        ? box.current
        : advised.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
  const revisit = revisitOf(review)
  return (
    <DecisionWindow
      act="reject"
      title={(review.actions.rejectionReturns ? m.bench_refuse : m.bench_refuseDisagree)()}
      about={about}
      confirm={m.bench_refuse()}
      ready={ready}
      spot={spot}
      first={first}
      owed={owed}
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
      <ReasonList
        reasons={reasons}
        value={reason}
        listRef={list}
        onChange={setReasonId}
        onPicked={write}
      />
      <Words
        required
        label={m.bench_opinion()}
        hint={(!review.actions.rejectionReturns
          ? m.bench_refuseOpinionHint
          : resubmits && revisit === null
            ? m.bench_refuseHint
            : m.bench_refuseFinalHint)()}
        seenBy={(review.actions.rejectionReturns
          ? m.bench_seenByParticipant
          : m.bench_seenByReviewers)()}
        rows={2}
        quotes={quotes}
        boxRef={box}
        value={comment}
        onChange={setComment}
      />
      {fields.length > 0 && (
        <div ref={advised}>
          <AdviceList review={review} fields={fields} advice={advice} onChange={setAdvice} />
        </div>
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
