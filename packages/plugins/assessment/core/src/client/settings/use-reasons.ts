import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { selectKey } from '@qualy/i18n-contract'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// The reasons a reviewer picks from, kept one at a time: each act takes
// effect as it is made, and its answer is the lists as they stand after it.

export type BatchSettingsDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatchSettings'>
export type ReasonRowDto = BatchSettingsDto['reasons']['reject'][number]
export type ReasonAct = keyof BatchSettingsDto['reasons']

type ReasonFailure = UseCaseApiFailure<
  Effect.Error<
    ReturnType<ReturnType<typeof useApi<typeof assessmentApi>>['assessment']['addReviewReason']>
  >
>

/** why a change to the reasons was refused, in words for whoever asked for it */
export const reasonRefusal = (error: ReasonFailure): string => {
  switch (error._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.error_batchNotFound()
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.error_batchReadOnly()
    case 'ASSESSMENT_REVIEW_REASON_INVALID':
      return m.settings_reasonRefused({ reason: selectKey(error.reason) })
  }
}

export function useReasons(batchId: string) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const params = { batchId }
  const key = query.assessment.getBatchSettings.key({ params })

  const stands = (answer: { readonly reasons: BatchSettingsDto['reasons'] }) => {
    queryClient.setQueryData(key, (held: BatchSettingsDto | undefined) =>
      held === undefined ? held : { ...held, reasons: answer.reasons },
    )
    // what a reviewer is offered travels with the round, and what was
    // changed is one line longer
    void queryClient.invalidateQueries({ queryKey: query.assessment.getBatch.key({ params }) })
    void queryClient.invalidateQueries({ queryKey: query.assessment.listBatchChanges.key() })
  }
  /** somebody else got there first: what the page shows is read again beside the words */
  const refused = (error: ReasonFailure) => {
    toast.error(reasonRefusal(error))
    void queryClient.invalidateQueries({ queryKey: key })
  }

  const add = useApiMutation({
    mutationFn: (input: { readonly act: ReasonAct; readonly label: string }) =>
      api.assessment.addReviewReason({ params, payload: input }),
    onSuccess: stands,
    onError: () => {},
  })
  const change = useApiMutation({
    mutationFn: ({
      reasonId,
      ...payload
    }: {
      readonly reasonId: string
      readonly label?: string
      readonly enabled?: boolean
    }) => api.assessment.changeReviewReason({ params: { ...params, reasonId }, payload }),
    onSuccess: stands,
    onError: () => {},
  })
  const turn = useApiMutation({
    mutationFn: ({ reasonId, enabled }: { readonly reasonId: string; readonly enabled: boolean }) =>
      api.assessment.changeReviewReason({ params: { ...params, reasonId }, payload: { enabled } }),
    onSuccess: stands,
    onError: refused,
  })
  const remove = useApiMutation({
    mutationFn: (reasonId: string) =>
      api.assessment.removeReviewReason({ params: { ...params, reasonId } }),
    onSuccess: stands,
    onError: refused,
  })
  return { add, change, turn, remove }
}
