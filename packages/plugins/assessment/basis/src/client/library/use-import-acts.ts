import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { basisApi, type ImportedCharter } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

/** what may be done to a file that is on its way into the library */
export const useImportActs = (one: Pick<ImportedCharter, 'charterId' | 'editionId'>) => {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const { charterId, editionId } = one
  const params = { charterId }
  const common = {
    onError: (error: Parameters<typeof refusalWords>[0]) => toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() }),
  }
  const unlock = useApiMutation({
    mutationFn: (password: string) =>
      assessmentBasis.unlockCharter({ params, payload: { password } }),
    ...common,
  })
  const again = useApiMutation({
    mutationFn: () => assessmentBasis.readCharterAgain({ params }),
    ...common,
  })
  const decide = useApiMutation({
    mutationFn: (as: 'edition' | 'own') =>
      assessmentBasis.decideCharterLikeness({ params, payload: { as } }),
    ...common,
    onSuccess: (_, as) => toast.success(as === 'edition' ? m.done_edition() : m.done_own()),
  })
  const drop = useApiMutation({
    mutationFn: () => assessmentBasis.dropCharterDraft({ params }),
    ...common,
    onSuccess: () => toast.success(m.done_dropped()),
  })
  return {
    unlock,
    again,
    decide,
    drop,
    /** which edition these are about, for whoever goes on to it */
    editionId,
    busy: unlock.isPending || again.isPending || decide.isPending || drop.isPending,
  }
}

export type ImportActs = ReturnType<typeof useImportActs>
