import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery } from '@qualy/web-runtime'
import { assessmentApi } from '../api.ts'

/** the open round of one claim, as far as this reader may be told */
export function useReviewTracking(entryId: string, enabled = true) {
  const query = useApiQuery(assessmentApi)
  const result = useQuery({
    ...query.assessment.getReviewTracking.queryOptions({ params: { entryId } }),
    enabled,
    staleTime: 15_000,
    retry: false,
  })
  const tracking = result.data
  return tracking?.available === true && tracking.stages.length > 0 ? tracking : null
}
