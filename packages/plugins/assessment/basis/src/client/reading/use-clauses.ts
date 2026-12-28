import type { ApiResult } from '@qualy/web-runtime/api'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'

/** a clause a question goes by, as somebody reads it who does not run the round */
export type ReadClause = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'listQuestionClauses'
>['clauses'][number]

export const useClauses = (itemId: string): readonly ReadClause[] | undefined => {
  const query = useApiQuery(basisApi).assessmentBasis
  return useQuery({
    ...query.listQuestionClauses.queryOptions({ params: { itemId } }),
    staleTime: 60_000,
  }).data?.clauses
}

/** the clauses by the charter each is of, in the order they are gone by */
export const byCharter = (clauses: readonly ReadClause[]) => {
  const charters = new Map<string, ReadClause[]>()
  for (const clause of clauses) {
    const known = charters.get(clause.charterId)
    if (known === undefined) charters.set(clause.charterId, [clause])
    else known.push(clause)
  }
  return [...charters.values()]
}
