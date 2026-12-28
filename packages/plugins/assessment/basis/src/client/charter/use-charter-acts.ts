import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

type Api = ReturnType<typeof useApi<typeof basisApi>>['assessmentBasis']
/** one act on the clauses of an edition, as the server takes it */
export type ClauseAct = Parameters<Api['changeCharterClause']>[0]['payload']['act']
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

  const change = useApiMutation({
    mutationFn: ({ revision, act }: { readonly revision: number; readonly act: ClauseAct }) =>
      assessmentBasis.changeCharterClause({ params, payload: { revision, act } }),
    ...common,
  })
  const settle = useApiMutation({
    mutationFn: (payload: { readonly doubtIds: readonly string[]; readonly settled: string }) =>
      assessmentBasis.settleCharterDoubts({ params, payload }),
    ...common,
    onSuccess: ({ placed }) => {
      if (!placed) toast.info(m.proof_notPlaced())
    },
  })
  const confirm = useApiMutation({
    mutationFn: ({ page, confirmed }: { readonly page: number; readonly confirmed: boolean }) =>
      assessmentBasis.confirmCharterPage({
        params: { ...params, number: String(page) },
        payload: { confirmed },
      }),
    ...common,
  })
  const readPage = useApiMutation({
    mutationFn: (page: number) =>
      assessmentBasis.readCharterPage({ params: { ...params, number: String(page) } }),
    ...common,
    onSuccess: ({ doubts }) =>
      toast.success(doubts === 0 ? m.page_readSame() : m.page_readApart({ count: doubts })),
  })
  const revise = useApiMutation({
    mutationFn: () => assessmentBasis.reviseCharter({ params }),
    ...common,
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
  const openOriginal = useApiMutation({
    mutationFn: (open: boolean) =>
      assessmentBasis.openCharterOriginal({ params, payload: { open } }),
    ...common,
  })
  const tidy = useApiMutation({
    mutationFn: () => assessmentBasis.tidyCharter({ params }),
    ...common,
  })
  const leave = useApiMutation({
    mutationFn: () => assessmentBasis.leaveCharterDrafts({ params }),
    ...common,
  })
  return {
    change,
    settle,
    confirm,
    readPage,
    revise,
    drop,
    withdraw,
    openOriginal,
    tidy,
    leave,
    busy: change.isPending || settle.isPending || confirm.isPending || readPage.isPending,
  }
}

export type CharterActs = ReturnType<typeof useCharterActs>
