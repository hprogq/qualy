import type { ApiResult } from '@qualy/web-runtime/api'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { roundRead } from './use-bound.ts'

// The dictionaries a question's claims are looked up in, as they are saved,
// and those there are to choose from.

type Lists = ApiResult<typeof basisApi, 'assessmentBasis', 'listQuestionDictionaries'>
export type BoundDictionary = Lists['questions'][number]['dictionaries'][number]

const NOTHING: readonly BoundDictionary[] = []

export const useBoundDictionaries = (batchId: string, itemId: string, enabled = true) => {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery({
    ...query.listQuestionDictionaries.queryOptions(roundRead(batchId)),
    enabled,
    staleTime: 30_000,
  })
  const list =
    read.data === undefined
      ? undefined
      : (read.data.questions.find((one) => one.itemId === itemId)?.dictionaries ?? NOTHING)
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
