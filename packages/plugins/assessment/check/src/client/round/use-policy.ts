import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { checkApi, roundRead } from '../api.ts'

export const usePolicy = (batchId: string) => {
  const query = useApiQuery(checkApi).assessmentCheck
  return useQuery({ ...query.getCheckPolicy.queryOptions(roundRead(batchId)), staleTime: 15_000 })
}
