import { useApiQuery, usePageRouteParams } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { PhaseGatedCode } from '../../permission-codes.ts'
import { assessmentApi } from '../api.ts'
import { stagesOf } from '../batch/flow.ts'
import { standingOf } from './acts.ts'

/** whether something may be done in the round of the address now, as far as its stages say */
export const useOpenNow = (code: PhaseGatedCode): boolean => {
  const query = useApiQuery(assessmentApi)
  const { batchId } = usePageRouteParams('batchId')
  const { data } = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
  })
  return standingOf(code, stagesOf(data?.timeline ?? []), 0).here !== undefined
}
