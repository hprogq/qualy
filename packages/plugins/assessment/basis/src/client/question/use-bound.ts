import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'

// The clauses a question of a round is judged by: which they are, and the
// ways to change them. All of it takes effect at once, whether or not the
// question itself has anything that is not saved yet.

type Lists = ApiResult<typeof basisApi, 'assessmentBasis', 'listRoundClauses'>
export type BoundClause = Lists['questions'][number]['clauses'][number]
export interface BoundList {
  readonly clauses: readonly BoundClause[]
  readonly token: string | null
}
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
  'proposeQuestionClauses'
>['clauses'][number]

export { CLAUSES_MOST } from '../../question/words.ts'

export const roundRead = (batchId: string) => ({ params: { batchId } })

const NOTHING: BoundList = { clauses: [], token: null }

/** what a round's questions go by; one that goes by nothing is not among them */
export const useBoundClauses = (batchId: string, itemId: string) => {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery({
    ...query.listRoundClauses.queryOptions(roundRead(batchId)),
    staleTime: 30_000,
  })
  const list: BoundList | undefined =
    read.data === undefined
      ? undefined
      : (read.data.questions.find((one) => one.itemId === itemId) ?? NOTHING)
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

export const useBinding = (batchId: string, itemId: string) => {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const key = query.listRoundClauses.key(roundRead(batchId))
  const params = { batchId, itemId }
  const common = {
    onSuccess: (saved: BoundList) =>
      queryClient.setQueryData<Lists>(key, (before) => {
        if (before === undefined) return before
        const others = before.questions.filter((one) => one.itemId !== itemId)
        return {
          questions: saved.clauses.length === 0 ? others : [...others, { itemId, ...saved }],
        }
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  }
  const bind = useApiMutation({
    mutationFn: (payload: {
      readonly token: string | null
      readonly clauseIds: readonly string[]
    }) => assessmentBasis.putQuestionClauses({ params, payload }),
    ...common,
    onError: (error) => void toast.error(refusalWords(error)),
  })
  const follow = useApiMutation({
    mutationFn: (payload: {
      readonly charterId: string
      readonly editionId: string
      readonly follow: boolean
    }) => assessmentBasis.followCharterEdition({ params, payload }),
    ...common,
    onError: (error) => void toast.error(refusalWords(error)),
  })
  return { bind, follow }
}
