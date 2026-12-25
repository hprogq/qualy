import { useMemo } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { spansOf, type StageSpan } from './stage-scale.ts'

const NONE: readonly StageSpan[] = []

/** the stages of the round that have a time */
export const useStageSpans = (batchId: string): readonly StageSpan[] => {
  const query = useApiQuery(assessmentApi)
  const timeline = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params: { batchId } }),
    staleTime: 60_000,
  })
  return useMemo(
    () => (timeline.data === undefined ? NONE : spansOf(timeline.data.timeline)),
    [timeline.data],
  )
}
