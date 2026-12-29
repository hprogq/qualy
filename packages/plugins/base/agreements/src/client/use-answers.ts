import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { agreementsApi, type OwnAgreement } from './api.ts'
import { refusalWords } from './refusal-words.ts'

export type Said = NonNullable<OwnAgreement['answer']>

/**
 * What saying no is, for one as it stands: no to all of it, or only to what has
 * come to it since they agreed, where that goes on as it was.
 */
export const noTo = ({ due, holds }: OwnAgreement): Said => (due && holds ? 'kept' : 'declined')

/** everything the reader is or was asked, and saying something to one of them */
export const useAnswers = () => {
  const { agreements } = useApi(agreementsApi)
  const query = useApiQuery(agreementsApi).agreements
  const queryClient = useQueryClient()
  const listed = query.listSelfAgreements.key()
  const read = useQuery(query.listSelfAgreements.queryOptions())
  const say = useApiMutation({
    mutationFn: ({ to, said }: { to: OwnAgreement; said: Said }) =>
      agreements.putSelfAgreement({
        params: { code: to.code },
        payload:
          said === 'declined' ? { answer: said } : { answer: said, digest: to.told?.digest ?? '' },
      }),
    onSuccess: (now) => {
      const all = queryClient.setQueryData<{ agreements: readonly OwnAgreement[] }>(
        listed,
        (before) => ({
          agreements: (before?.agreements ?? []).map((one) => (one.code === now.code ? now : one)),
        }),
      )
      queryClient.setQueryData(query.getSelfAgreementsLapsed.key(), {
        lapsed: all?.agreements.some(({ lapsed }) => lapsed) ?? false,
      })
    },
    // what was read is not what is asked any more: it is read again, and
    // said once more by whoever goes on with it
    onError: (refusal) => {
      toast.error(refusalWords(refusal))
      void queryClient.invalidateQueries({ queryKey: listed })
    },
  })
  return { read, say }
}
