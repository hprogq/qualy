import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { roundRead } from './use-bound.ts'
import * as m from '#messages'

// The dictionaries a question's claims are looked up in.

type Lists = ApiResult<typeof basisApi, 'assessmentBasis', 'listQuestionDictionaries'>
export type BoundDictionary = Lists['questions'][number]['dictionaries'][number]
interface BoundList {
  readonly dictionaries: readonly BoundDictionary[]
  readonly token: string | null
}

export { DICTIONARIES_MOST } from '../../question/words.ts'

const NOTHING: BoundList = { dictionaries: [], token: null }

export const useBoundDictionaries = (batchId: string, itemId: string) => {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery({
    ...query.listQuestionDictionaries.queryOptions(roundRead(batchId)),
    staleTime: 30_000,
  })
  const list: BoundList | undefined =
    read.data === undefined
      ? undefined
      : (read.data.questions.find((one) => one.itemId === itemId) ?? NOTHING)
  return { ...read, list }
}

export const useRoundDictionaries = (batchId: string, enabled: boolean) => {
  const query = useApiQuery(basisApi).assessmentBasis
  return useQuery({
    ...query.listRoundDictionaries.queryOptions(roundRead(batchId)),
    enabled,
    staleTime: 30_000,
  })
}

export const useDictionaryBinding = (batchId: string, itemId: string) => {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const key = query.listQuestionDictionaries.key(roundRead(batchId))
  const params = { batchId, itemId }
  const common = {
    onSuccess: (saved: BoundList) =>
      queryClient.setQueryData<Lists>(key, (before) => {
        if (before === undefined) return before
        const others = before.questions.filter((one) => one.itemId !== itemId)
        return {
          questions: saved.dictionaries.length === 0 ? others : [...others, { itemId, ...saved }],
        }
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  }
  const bind = useApiMutation({
    mutationFn: (payload: {
      readonly token: string | null
      readonly dictionaryIds: readonly string[]
    }) => assessmentBasis.putQuestionDictionaries({ params, payload }),
    ...common,
    onError: (error) =>
      void toast.error(
        error._tag === 'ASSESSMENT_DICTIONARY_CHANGED'
          ? m.refused_listChanged()
          : refusalWords(error),
      ),
  })
  const follow = useApiMutation({
    mutationFn: (payload: {
      readonly follow: readonly string[]
      readonly keep: readonly string[]
    }) => assessmentBasis.followDictionaryEdition({ params, payload }),
    ...common,
    onError: (error) => void toast.error(refusalWords(error)),
  })
  return { bind, follow }
}
