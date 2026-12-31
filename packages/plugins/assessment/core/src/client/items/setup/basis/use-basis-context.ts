import { useMemo } from 'react'
import { type QuestionBasisContext, type QuestionContent } from '../../../../surfaces.ts'
import type { Setup } from '../setup.ts'

/** what is told of a question to whoever keeps something it is judged by */
export const useBasisContext = ({
  question,
  work,
}: Setup): Omit<QuestionBasisContext, 'shown'> & { readonly question: QuestionContent } => {
  const { item, parts, draft, config, itemType } = question
  const content = useMemo(
    (): QuestionContent => ({
      title: draft.title,
      scoreGroupId: draft.scoreGroupId,
      maxEntries: null,
      itemType,
      config,
    }),
    [draft.title, draft.scoreGroupId, itemType, config],
  )
  return {
    batchId: work.batchId,
    item: item === null ? null : { id: item.id, title: item.title },
    parts,
    question: content,
  }
}
