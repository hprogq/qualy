import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { checkApi, type Choice, roundRead } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'

export type Said = 'agreed' | 'declined' | 'withdrawn'

/**
 * What somebody said to having their claims of a round read, and saying it. A
 * round that has no such thing answers so, and there is nothing to be shown.
 */
export const useChoice = (batchId: string) => {
  const { assessmentCheck } = useApi(checkApi)
  const query = useApiQuery(checkApi).assessmentCheck
  const queryClient = useQueryClient()
  const key = query.getCheckChoice.key(roundRead(batchId))
  const { data } = useQuery({
    ...query.getCheckChoice.queryOptions(roundRead(batchId)),
    staleTime: 60_000,
    // that there is nothing of the kind here does not change by asking again
    retry: false,
  })
  const say = useApiMutation({
    mutationFn: (said: Said) =>
      assessmentCheck.putCheckChoice({
        ...roundRead(batchId),
        payload:
          said === 'agreed' ? { choice: said, digest: data?.digest ?? '' } : { choice: said },
      }),
    onSuccess: (choice) => queryClient.setQueryData<Choice>(key, choice),
    onError: (error) => void toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
  return { choice: data, say }
}
