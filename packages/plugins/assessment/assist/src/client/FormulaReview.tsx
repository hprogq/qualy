'use client'
import { useEffect } from 'react'
import type {
  FormulaReviewContext,
  ProposedFormula,
} from '@qualy/plugin-assessment-formula/surfaces'
import { reportReview, useAssistant } from '@qualy/web-runtime'
import * as m from '#messages'
import type { FormulaChange } from '../formula-card.ts'

// A change of the assistant's to a formula, read over on the formula's own
// page: put up when its card is opened to be looked at, and taken down when
// the assistant takes it away. What the author does with it goes back to the
// assistant, which asks the formula itself what came of it.
export default function FormulaReview({
  context: { functionId, propose },
}: {
  context: FormulaReviewContext
}) {
  const { review } = useAssistant()
  const mine =
    review?.object.type === 'formula' && review.object.id === functionId ? review : undefined
  useEffect(() => {
    if (!mine) return
    const { baseRevision, base, formula } = mine.detail as FormulaChange
    return propose({
      ref: 'assistant:' + mine.conversationId.toLowerCase(),
      title: m.cardTitle(),
      baseRevision,
      // the library made them, so they are what it keeps
      base: base as unknown as ProposedFormula,
      formula: formula as unknown as ProposedFormula,
      onEnd: (how) => reportReview(mine, how),
    })
  }, [mine, propose])
  return null
}
