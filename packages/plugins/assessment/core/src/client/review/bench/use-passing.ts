import { useState } from 'react'
import { useList } from '@qualy/web-i18n'
import type { FieldDraft } from '@qualy/web-value-form/model'
import type { WordedDecision } from '../decide/worded.ts'
import type { ReviewDto } from '../dto.ts'
import { type DraftReceipt, stageDraftId, useLocalDraft } from '../use-draft.ts'
import { useDetermination } from './use-determination.ts'
import { worthWords } from './worth-words.ts'

// Everything an approval is made of, from the first value typed beside the
// claim to the word that goes with it. Kept on this device as one draft,
// because the determination is written on the claim and the words in the
// window, and either is there again after the other was left.

export const usePassing = (review: ReviewDto, held: WordedDecision | undefined) => {
  const determination = useDetermination(review, held)
  const [comment, setComment] = useState(held?.comment ?? '')
  const [why, setWhy] = useState(held?.recognition?.reason ?? '')
  const { drafts, blank, locked, values, changed, preview } = determination
  const worth = worthWords(determination, useList())
  const draft = useLocalDraft<{
    comment: string
    reason: string
    values: Record<string, FieldDraft>
  }>({
    // only whoever may decide has something of their own to keep, and a
    // sitting that has settled its text leaves nothing to write
    id:
      review.capabilities.canDecide && !locked
        ? stageDraftId(review.id, 'approve', review.chain)
        : null,
    value: { comment, reason: why, values: drafts },
    empty: (one) =>
      one.comment === '' &&
      one.reason === '' &&
      JSON.stringify(one.values) === JSON.stringify(blank),
    onRestore: (one) => {
      setComment(one.comment)
      setWhy(one.reason)
      determination.restore(one.values)
    },
  })
  const determined = review.recognitionForm === null || values !== null
  return {
    determination,
    /** what it comes to as it is determined now, or why it comes to nothing */
    worth,
    /** why it cannot be passed as it is determined now; undefined where it can */
    owes: worth.tone === 'bad' ? worth.says : undefined,
    comment,
    setComment,
    why,
    setWhy,
    draft,
    startAgain: () => {
      setComment('')
      setWhy('')
      determination.restore(blank)
    },
    ready:
      determined &&
      (changed.length === 0 || why.trim() !== '') &&
      // values the rule will not take are stopped here, not after the press
      preview.kind !== 'refused' &&
      preview.kind !== 'issues',
    /** the approval as it goes out, and the kept draft it was made of */
    worded: (): {
      readonly decision: WordedDecision
      readonly receipt: Promise<DraftReceipt | null>
    } => ({
      receipt: draft.snapshot(),
      decision: {
        comment: comment.trim(),
        ...(review.recognitionForm === null || values === null
          ? {}
          : { recognition: { values, ...(changed.length > 0 ? { reason: why.trim() } : {}) } }),
      },
    }),
  }
}

export type Passing = ReturnType<typeof usePassing>
