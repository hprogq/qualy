import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import type { ChosenChanges, ChosenStaff } from './deeds.ts'
import { staffRefusal } from './refusals.ts'
import type { Staff } from './use-staff.ts'
import { codeNames } from './words.ts'
import * as m from '#messages'

// What is done at a press, because it can be undone by another: an offer
// taken or put back to wait, a loss read, something turned on again.

export const useStaffActs = ({ batch, refresh }: Pick<Staff, 'batch' | 'refresh'>) => {
  const api = useApi(assessmentApi)
  const params = { batchId: batch.id }
  const decide = useApiMutation({
    mutationFn: (asked: {
      readonly act: 'accept' | 'reopen' | 'read'
      readonly changes: ChosenChanges
    }) => api.assessment.decideAccessChanges({ params, payload: { ...asked, reason: null } }),
    onSuccess: ({ done }, { act }) => {
      toast.success(
        act === 'accept'
          ? m.access_doneAccept({ count: done })
          : act === 'read'
            ? m.access_doneRead({ count: done })
            : m.access_doneReopen({ count: done }),
      )
    },
    onError: (error) => {
      toast.error(staffRefusal(error) ?? formatError(error))
    },
    onSettled: refresh,
  })
  const turnOn = useApiMutation({
    mutationFn: (asked: { readonly whom: ChosenStaff; readonly codes: readonly string[] }) =>
      api.assessment.turnAccess({
        params,
        payload: { whom: asked.whom, codes: [...asked.codes], off: false, reason: null },
      }),
    onSuccess: ({ people }, { codes }) => {
      toast.success(
        people === 1
          ? m.access_doneOn({ names: codeNames(codes).join(m.records_pause()) })
          : m.access_doneOnMany({ count: people }),
      )
    },
    onError: (error) => {
      toast.error(staffRefusal(error) ?? formatError(error))
    },
    onSettled: refresh,
  })
  return {
    decide: decide.mutate,
    turnOn: turnOn.mutate,
    busy: decide.isPending || turnOn.isPending,
  }
}
