import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import type { PersonContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { llmApi } from '../api.ts'
import * as m from '#messages'

/** what somebody else has used, and letting it begin anew once that is confirmed */
export const usePersonUsage = ({ userId, name, onChanged }: PersonContext) => {
  const api = useApi(llmApi)
  const query = useApiQuery(llmApi)
  const cache = useQueryClient()
  const params = { userId }
  const read = useQuery(query.llmFeatures.personAllowance.queryOptions({ params }))
  const [asking, ask] = useState(false)
  const reset = useApiMutation({
    mutationFn: () => api.llmFeatures.resetAllowance({ params }),
    onSuccess: () => {
      ask(false)
      toast.success(m.usage_resetDone())
      onChanged()
    },
    // they are gone, or AI is off by now: either is seen once it is read again
    onError: () => void toast.error(m.usage_resetFailed()),
    onSettled: () =>
      cache.invalidateQueries({ queryKey: query.llmFeatures.personAllowance.key({ params }) }),
  })
  const allowance = read.data?.allowance ?? null
  return {
    allowance,
    /** there is something to set back */
    used: allowance !== null && (allowance.used > 0 || allowance.spent),
    ask: () => ask(true),
    confirmation: (
      <ConfirmDialog
        open={asking}
        title={m.usage_resetAsk({ name })}
        description={m.usage_resetSays()}
        confirmLabel={m.usage_reset()}
        cancelLabel={commonMessages.action_cancel()}
        pending={reset.isPending}
        onCancel={() => ask(false)}
        onConfirm={() => reset.mutate()}
      />
    ),
  }
}
