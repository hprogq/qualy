'use client'
import { useEffect, useRef } from 'react'
import type { FormulaEditorPanelContext } from '@qualy/plugin-assessment-formula/surfaces'
import { reportReview, useAssistant, type AssistantReview } from '@qualy/web-runtime'
import * as m from '#messages'
import type { FormulaChange } from '../formula-card.ts'

// A change of the assistant's in the formula's own editor: put up there when
// its card is opened to be looked at, and taken down when the assistant takes
// it away, because it was decided somewhere else or no longer waits. What the
// author does with it goes back to the assistant, which asks the formula
// itself what came of it.
export default function FormulaReview({ context }: { context: FormulaEditorPanelContext }) {
  const { review } = useAssistant()
  const mine =
    context.panel === 'review' &&
    review?.object.type === 'formula' &&
    review.object.id === context.functionId
      ? review
      : undefined
  const up = useRef<{ readonly of: AssistantReview; readonly ref: string }>(undefined)
  useEffect(() => {
    const was = up.current
    if (was?.of === mine) return
    if (!mine) {
      up.current = undefined
      if (was && context.reviewing?.ref === was.ref) context.review(null)
      return
    }
    const { baseRevision, base, source, examples } = mine.detail as FormulaChange
    const from = 'assistant:' + mine.conversationId.toLowerCase()
    const ref = from + ':' + String(mine.change)
    up.current = { of: mine, ref }
    context.review({
      ref,
      title: m.cardTitle(),
      mark: 'sparkles',
      base,
      source,
      examples,
      comparePublished: true,
      saveFrom: { ref: from, revision: baseRevision },
      onDecision: (status) => reportReview(mine, status),
    })
  }, [context, mine])
  return null
}
