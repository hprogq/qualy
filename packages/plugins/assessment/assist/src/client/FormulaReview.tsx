'use client'
import { useEffect } from 'react'
import type {
  FormulaReviewContext,
  ProposedFormula,
} from '@qualy/plugin-assessment-formula/surfaces'
import { reportReview, useAssistant, useReviewPlace } from '@qualy/web-runtime'
import * as m from '#messages'
import type { FormulaChange } from '../formula-card.ts'

// A change of the assistant's to a formula, read over on the formula's own
// page: it waits there as soon as there is one, is turned to when its card is
// pressed, and is taken down when the assistant takes it away. What the author does with it goes back to the
// assistant, which asks the formula itself what came of it.
export default function FormulaReview({
  context: { functionId, propose },
}: {
  context: FormulaReviewContext
}) {
  const { review } = useAssistant()
  useReviewPlace({ type: 'formula', id: functionId })
  const mine =
    review?.object.type === 'formula' && review.object.id === functionId ? review : undefined
  useEffect(() => {
    if (!mine) return
    const { baseRevision, base, formula, summary } = mine.detail as FormulaChange
    return propose({
      title: summary ?? m.cardTitle(),
      baseRevision,
      // the library made them, so they are what it keeps
      base: base as unknown as ProposedFormula,
      formula: formula as unknown as ProposedFormula,
      asked: mine.asked,
      onEnd: (how) => reportReview(mine, how),
    })
  }, [mine, propose])
  return null
}
