import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { type DictionaryRefusal, dictionaryWords } from '../words/dictionary-words.ts'
import * as m from '#messages'

/** everything that may be done to a dictionary as a whole */
export const useDictionaryActs = (dictionaryId: string) => {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const params = { dictionaryId }
  const common = {
    onError: (refusal: DictionaryRefusal) => void toast.error(dictionaryWords(refusal)),
    // somebody else may have changed it, which is why it was refused
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  }
  return {
    publish: useApiMutation({
      mutationFn: () => assessmentBasis.publishDictionary({ params }),
      ...common,
      onSuccess: ({ number }) => toast.success(m.dictionary_published({ number })),
    }),
    discard: useApiMutation({
      mutationFn: () => assessmentBasis.discardDictionaryDraft({ params }),
      ...common,
    }),
    withdraw: useApiMutation({
      mutationFn: (withdrawn: boolean) =>
        assessmentBasis.withdrawDictionary({ params, payload: { withdrawn } }),
      ...common,
      onSuccess: (_, withdrawn) =>
        toast.success(withdrawn ? m.dictionary_withdrawnDone() : m.dictionary_reinstatedDone()),
    }),
    rename: useApiMutation({
      mutationFn: (name: string) => assessmentBasis.renameDictionary({ params, payload: { name } }),
      ...common,
    }),
  }
}

export type DictionaryActs = ReturnType<typeof useDictionaryActs>
