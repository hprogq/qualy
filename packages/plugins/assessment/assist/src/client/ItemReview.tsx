'use client'
import { useEffect, useLayoutEffect } from 'react'
import type { QuestionReviewContext } from '@qualy/plugin-assessment/surfaces'
import { isProposed } from '@qualy/ui-contract'
import { leaveReview, reportReview, useAssistant } from '@qualy/web-runtime'
import * as m from '#messages'
import type { QuestionChange, QuestionDraft } from '../item-card.ts'
import { ITEM } from '../items.ts'

// What the assistant would do about a question, read over on the question's
// own pages: put there when its card is opened to be looked at, and taken away
// when the assistant takes it away. A change goes into the form; a question
// that is not there yet has the page it would have. What the reader does with
// either goes back to the assistant, which asks what came of it itself.
export default function ItemReview({
  context: { batchId, itemId, propose, bring },
}: {
  context: QuestionReviewContext
}) {
  const { review, settling = false } = useAssistant()
  const about = review?.object.type === ITEM ? review : undefined
  const mine = itemId !== null && about?.object.id === itemId ? about : undefined
  useEffect(() => {
    if (!mine) return
    const { revisionId, title, scoreGroupId, maxEntries, itemType, config } =
      mine.detail as QuestionChange
    return propose({
      title: m.cardTitle(),
      revisionId,
      question: { title, scoreGroupId, maxEntries, itemType, config },
      onEnd: (how) => (how === 'left' ? leaveReview(mine) : reportReview(mine, how)),
    })
  }, [mine, propose])
  const made =
    about && isProposed(about.object.id) && about.object.within?.id === batchId ? about : undefined
  // it is there with the page that was opened for it, not a moment after
  useLayoutEffect(() => {
    if (!made) return
    const { grounds, kept, ...question } = made.detail as QuestionDraft
    return bring({
      ...{ id: made.object.id, question, grounds, kept },
      tag: m.draftTag(),
      standing: m.draftStanding(),
      at: made.line,
      of: made.of,
      busy: settling,
      onTake: () => reportReview(made, 'accepted'),
      onLeave: () => reportReview(made, 'declined'),
      onSaved: (item) => reportReview(made, 'applied', { made: item }),
    })
  }, [made, settling, bring])
  return null
}
