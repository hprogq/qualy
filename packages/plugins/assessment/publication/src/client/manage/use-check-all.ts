import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { publicationApi } from '../api.ts'
import { sayFailure } from '../refusals.ts'
import * as m from '#messages'

/** works everything out again from the record of the round, for as many as there are */
export function useCheckAll(publicationId: string) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  return useApiMutation({
    mutationFn: () => api.assessmentPublication.checkPublication({ params: { publicationId } }),
    onSuccess: ({ intact, frame, differences }) => {
      if (intact && frame && differences === 0) toast.success(m.check_passed())
      else toast.error(m.check_notPassed())
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
}
