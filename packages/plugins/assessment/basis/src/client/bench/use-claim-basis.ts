import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'

// What one claim is judged by, for whoever judges it. Asked of each claim,
// because it is the claim somebody may read or not; and until the answer is
// there it is what the claim before it had, where that was to the same
// question.

export type ClaimBasis = ApiResult<typeof basisApi, 'assessmentBasis', 'getClaimBasis'>

export const useClaimBasis = (
  instanceId: string,
  itemId: string,
  /** another number each time somebody changed something of it */
  changes = 0,
) => {
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const { queryKey, ...options } = query.getClaimBasis.queryOptions({ params: { instanceId } })
  const asked = useQuery({
    queryKey,
    ...options,
    staleTime: 30_000,
    placeholderData: () =>
      queryClient
        .getQueriesData<ClaimBasis>({ queryKey: query.getClaimBasis.key() })
        .map(([, data]) => data)
        .findLast((data) => data?.itemId === itemId),
  })
  const heard = useRef(changes)
  useEffect(() => {
    if (heard.current === changes) return
    heard.current = changes
    void queryClient.invalidateQueries({ queryKey: query.getClaimBasis.key() })
  }, [changes, query, queryClient])
  return asked
}
