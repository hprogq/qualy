import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { checkApi, type Choice, roundRead } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'

export type Said = 'agreed' | 'declined' | 'withdrawn'

/**
 * What somebody said to having their claims of a round read, and saying it.
 * Where the round has no such thing there is nothing to be shown.
 */
export const useChoice = (batchId: string) => {
  const { assessmentCheck } = useApi(checkApi)
  const query = useApiQuery(checkApi).assessmentCheck
  const queryClient = useQueryClient()
  const key = query.getCheckChoice.key(roundRead(batchId))
  const { data } = useQuery({
    ...query.getCheckChoice.queryOptions(roundRead(batchId)),
    staleTime: 60_000,
  })
  const mine = data?.mine ?? undefined
  const say = useApiMutation({
    mutationFn: (said: Said) =>
      assessmentCheck.putCheckChoice({
        ...roundRead(batchId),
        payload:
          said === 'agreed' ? { choice: said, digest: mine?.digest ?? '' } : { choice: said },
      }),
    onSuccess: (choice) => queryClient.setQueryData<{ mine: Choice }>(key, { mine: choice }),
    onError: (error) => void toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
  return { choice: mine, say }
}
