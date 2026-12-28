import type { ApiResult } from '@qualy/web-runtime/api'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'

// What a list has for some words. Whoever judges asks for the claim before
// them, and whoever files for the question they file under: each may read it
// for a reason of their own.

export type Lookup = ApiResult<typeof basisApi, 'assessmentBasis', 'lookUpForClaim'>
export type FoundRow = Lookup['rows'][number]

export interface Looked {
  /** what is looked for, and nothing is where it is empty */
  readonly asked: string
  readonly data: Lookup | undefined
  readonly isError: boolean
  readonly error: unknown
  readonly isFetching: boolean
  readonly refetch: () => Promise<unknown>
}

const how = (asked: string) => ({
  enabled: asked !== '',
  // the rows before stay until the next ones are there
  placeholderData: (before: Lookup | undefined) => before,
  staleTime: 60_000,
})

export const useClaimLookup = (instanceId: string, dictionary: string, words: string): Looked => {
  const query = useApiQuery(basisApi).assessmentBasis
  const q = words.trim()
  const { data, isError, error, isFetching, refetch } = useQuery({
    ...query.lookUpForClaim.queryOptions({ params: { instanceId }, query: { q, dictionary } }),
    ...how(q),
  })
  return { asked: q, data, isError, error, isFetching, refetch }
}

export const useQuestionLookup = (itemId: string, dictionary: string, words: string): Looked => {
  const query = useApiQuery(basisApi).assessmentBasis
  const q = words.trim()
  const { data, isError, error, isFetching, refetch } = useQuery({
    ...query.lookUpForQuestion.queryOptions({ params: { itemId }, query: { q, dictionary } }),
    ...how(q),
  })
  return { asked: q, data, isError, error, isFetching, refetch }
}
