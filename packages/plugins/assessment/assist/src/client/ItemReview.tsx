'use client'
import { useEffect } from 'react'
import type { QuestionReviewContext } from '@qualy/plugin-assessment/surfaces'
import { leaveReview, reportReview, useAssistant } from '@qualy/web-runtime'
import * as m from '#messages'
import type { QuestionChange } from '../item-card.ts'
import { ITEM } from '../items.ts'

// A change of the assistant's to a question, read over in the question's own
// form: put in when its card is opened to be looked at, and taken out when
// the assistant takes it away. What the reader does with it goes back to the
// assistant, which asks the question itself what came of it.
export default function ItemReview({
  context: { itemId, propose },
}: {
  context: QuestionReviewContext
}) {
  const { review } = useAssistant()
  const mine = review?.object.type === ITEM && review.object.id === itemId ? review : undefined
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
  return null
}
