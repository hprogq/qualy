import { useCallback, useState } from 'react'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import type { RelatedClause } from './use-bound.ts'
import { useOnce } from './use-once.ts'

/**
 * The clauses a model takes to have to do with a question. It is asked once
 * somebody wants to know, and once more only where they ask again.
 */
export const useRelated = (batchId: string, itemId: string, wanted = true) => {
  const { assessmentBasis } = useApi(basisApi)
  const [data, setData] = useState<readonly RelatedClause[]>()
  const [refused, setRefused] = useState<string | null>(null)
  const { mutate, isPending } = useApiMutation({
    mutationFn: () => assessmentBasis.proposeQuestionClauses({ params: { batchId, itemId } }),
    onMutate: () => setRefused(null),
    onSuccess: ({ clauses }) => setData(clauses),
    onError: (error) => setRefused(refusalWords(error)),
  })
  const ask = useCallback(() => mutate(), [mutate])
  useOnce(wanted, ask)
  return { data, refused, ask, asking: isPending }
}
