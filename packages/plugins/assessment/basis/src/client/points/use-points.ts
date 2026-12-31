import { useQueryClient } from '@tanstack/react-query'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'

// The points claims of a round are judged by: one list for all of it, and one
// for each of its questions that has any. A list is written as a whole, by
// somebody who says which list they had before them.

type Lists = ApiResult<typeof basisApi, 'assessmentBasis', 'listReviewPoints'>
type ClaimBasis = ApiResult<typeof basisApi, 'assessmentBasis', 'getClaimBasis'>
export type PointList = Lists['round']
export type Point = PointList['points'][number]
export type PointKind = Point['kind']

/** a point as it is to be: one there is, whatever it says now, or a new one */
export interface PointWish {
  readonly id?: string
  readonly kind: PointKind
  readonly text: string
}

export { POINTS_MOST } from '../../question/words.ts'
export const POINT_LONGEST = 1_000

export const pointsRead = (batchId: string) => ({ params: { batchId } })

const NOTHING: PointList = { points: [], token: null }

export const usePointLists = (batchId: string, enabled = true) => {
  const query = useApiQuery(basisApi).assessmentBasis
  return useQuery({
    ...query.listReviewPoints.queryOptions(pointsRead(batchId)),
    enabled,
    staleTime: 30_000,
  })
}

/** the list of a question, or that of the whole round where none is named */
export const listOf = (lists: Lists | undefined, itemId: string | null): PointList | undefined =>
  lists === undefined
    ? undefined
    : itemId === null
      ? lists.round
      : (lists.questions.find((one) => one.itemId === itemId) ?? NOTHING)

export const usePointSaving = (batchId: string, itemId: string | null, list: PointList) => {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const key = query.listReviewPoints.key(pointsRead(batchId))
  const claims = query.getClaimBasis.key()
  return useApiMutation({
    mutationFn: (points: readonly PointWish[]) => {
      const payload = { token: list.token, points }
      return itemId === null
        ? assessmentBasis.putRoundReviewPoints({ params: { batchId }, payload })
        : assessmentBasis.putQuestionReviewPoints({ params: { batchId, itemId }, payload })
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<Lists>(key, (before) => {
        if (before === undefined) return before
        if (itemId === null) return { ...before, round: saved }
        const others = before.questions.filter((one) => one.itemId !== itemId)
        return {
          ...before,
          questions: saved.points.length === 0 ? others : [...others, { itemId, ...saved }],
        }
      })
      // and beside every claim that is judged by them
      queryClient.setQueriesData<ClaimBasis>({ queryKey: claims }, (before) =>
        before === undefined || before.batchId !== batchId
          ? before
          : itemId === null
            ? { ...before, points: { ...before.points, round: saved } }
            : before.itemId === itemId
              ? { ...before, points: { ...before.points, question: saved } }
              : before,
      )
    },
    onError: (error) => void toast.error(refusalWords(error)),
    // whatever came of it, somebody else may have been at it as well
    onSettled: () =>
      Promise.all([key, claims].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}
