import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import type { BasisDto, ReviewDto } from '../dto.ts'

// What the question of a claim is judged by, besides the rule on it. Asked of
// each claim, because it is the claim somebody may read or not; kept for its
// question, because it is the same for every claim to that.

const NONE: readonly BasisDto[] = []
const keptOf = (itemId: string) => ['assessment-basis-of-question', itemId] as const

export const useBasis = (review: ReviewDto): readonly BasisDto[] => {
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const { data } = useQuery({
    ...query.assessment.getReviewBasis.queryOptions({ params: { instanceId: review.id } }),
    // what surrounds a claim comes only to whoever may judge it or runs the round
    enabled: review.context !== null,
  })
  useEffect(() => {
    if (data !== undefined) queryClient.setQueryData(keptOf(review.itemId), data.texts)
  }, [data, queryClient, review.itemId])
  return data?.texts ?? queryClient.getQueryData<readonly BasisDto[]>(keptOf(review.itemId)) ?? NONE
}
