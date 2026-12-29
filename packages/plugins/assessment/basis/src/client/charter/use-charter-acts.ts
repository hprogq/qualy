import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

export type Refused = Parameters<typeof refusalWords>[0]

/** everything that may be done to a charter from its page */
export const useCharterActs = (charterId: string) => {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const params = { charterId }
  const refused = (error: Refused) => void toast.error(refusalWords(error))
  // what stands on the page is asked for again whatever came of it: somebody
  // else may have changed it, which is why it was refused
  const again = () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() })
  const common = { onError: refused, onSettled: again }

  const readPage = useApiMutation({
    mutationFn: (page: number) =>
      assessmentBasis.readCharterPage({ params: { ...params, number: String(page) } }),
    ...common,
    onSuccess: ({ doubts }) =>
      toast.success(doubts === 0 ? m.page_readSame() : m.page_readApart({ count: doubts })),
  })
  const drop = useApiMutation({
    mutationFn: () => assessmentBasis.dropCharterDraft({ params }),
    ...common,
    onSuccess: () => toast.success(m.done_dropped()),
  })
  const withdraw = useApiMutation({
    mutationFn: (withdrawn: boolean) =>
      assessmentBasis.withdrawCharter({ params, payload: { withdrawn } }),
    ...common,
    onSuccess: (_, withdrawn) =>
      toast.success(withdrawn ? m.charter_withdrawnDone() : m.charter_reinstatedDone()),
  })
  const tidy = useApiMutation({
    mutationFn: () => assessmentBasis.tidyCharter({ params }),
    ...common,
  })
  const leave = useApiMutation({
    mutationFn: () => assessmentBasis.leaveCharterDrafts({ params }),
    ...common,
  })
  return { readPage, drop, withdraw, tidy, leave }
}

export type CharterActs = ReturnType<typeof useCharterActs>
