import { useCallback, useRef, useState } from 'react'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { type LibraryRefusal, noModelWords, refusalWords } from '../words/refusal-words.ts'
import type { RelatedClause } from './use-bound.ts'
import { useOnce } from './use-once.ts'
import type { candidateOf } from './written.ts'

/** a question that is not finished may be too little to ask about */
export const askedWords = (error: LibraryRefusal | { readonly _tag: 'BAD_REQUEST' }): string =>
  error._tag === 'BAD_REQUEST' ? noModelWords('failed') : refusalWords(error)

/**
 * The clauses a model takes to have to do with a question as it stands on its
 * page. It is asked once somebody wants to know, and once more only where
 * they ask again.
 */
export const useRelated = (
  batchId: string,
  question: () => ReturnType<typeof candidateOf>,
  wanted: boolean,
) => {
  const { assessmentBasis } = useApi(basisApi)
  const [data, setData] = useState<readonly RelatedClause[]>()
  const [refused, setRefused] = useState<string | null>(null)
  const latest = useRef(question)
  latest.current = question
  const { mutate, isPending } = useApiMutation({
    mutationFn: () =>
      assessmentBasis.proposeClauses({
        params: { batchId },
        payload: { question: latest.current() },
      }),
    onMutate: () => setRefused(null),
    onSuccess: ({ clauses }) => setData(clauses),
    onError: (error) => setRefused(askedWords(error)),
    // no answer came at all: that was said already, and it can be asked again
    onSettled: (_, error) => {
      if (error) setRefused((said) => said ?? noModelWords('failed'))
    },
  })
  const ask = useCallback(() => mutate(), [mutate])
  useOnce(wanted, ask)
  return { data, refused, ask, asking: isPending }
}
