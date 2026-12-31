import type { ApiResult } from '@qualy/web-runtime/api'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'

// The clauses the questions of a round are judged by, as they are saved, and
// the charters more of them can be taken from.

type Lists = ApiResult<typeof basisApi, 'assessmentBasis', 'listRoundClauses'>
export type BoundClause = Lists['questions'][number]['clauses'][number]
export type RoundCharter = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'listRoundCharters'
>['charters'][number]
export type FoundClause = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'findRoundClauses'
>['clauses'][number]
export type RelatedClause = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'proposeClauses'
>['clauses'][number]

export const roundRead = (batchId: string) => ({ params: { batchId } })

const NOTHING: readonly BoundClause[] = []

/** what a round's questions go by; one that goes by nothing is not among them */
export const useBoundClauses = (batchId: string, itemId: string, enabled = true) => {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery({
    ...query.listRoundClauses.queryOptions(roundRead(batchId)),
    enabled,
    staleTime: 30_000,
  })
  const list =
    read.data === undefined
      ? undefined
      : (read.data.questions.find((one) => one.itemId === itemId)?.clauses ?? NOTHING)
  return { ...read, list }
}

/** the charters a round may refer to, and whether a model may be asked about them */
export const useRoundCharters = (batchId: string, enabled = true) => {
  const query = useApiQuery(basisApi).assessmentBasis
  return useQuery({
    ...query.listRoundCharters.queryOptions(roundRead(batchId)),
    enabled,
    staleTime: 60_000,
  })
}
