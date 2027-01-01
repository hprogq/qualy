import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { useLingering } from '@qualy/ui/use-lingering'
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
  const [asking, ask] = useState<'reset' | 'free' | null>(null)
  const about = useLingering(asking)
  const again = () =>
    cache.invalidateQueries({ queryKey: query.llmFeatures.personAllowance.key({ params }) })
  const reset = useApiMutation({
    mutationFn: () => api.llmFeatures.resetAllowance({ params }),
    onSuccess: () => {
      ask(null)
      toast.success(m.usage_resetDone())
      onChanged()
    },
    // they are gone, or AI is off by now: either is seen once it is read again
    onError: () => void toast.error(m.usage_resetFailed()),
    onSettled: again,
  })
  const limit = useApiMutation({
    mutationFn: (limited: boolean) =>
      api.llmFeatures.limitAllowance({ params, payload: { limited } }),
    onSuccess: (_, limited) => {
      ask(null)
      toast.success(limited ? m.usage_limitedDone() : m.usage_freeDone())
      onChanged()
    },
    onError: () => void toast.error(m.usage_resetFailed()),
    onSettled: again,
  })
  const allowance = read.data?.allowance ?? null
  return {
    allowance,
    /** missing where there is no limit that it would count against */
    onReset: allowance?.unlimited === null ? () => ask('reset') : undefined,
    pending: limit.isPending,
    // to be held again takes nothing back that was used, and can be undone at once
    onLimit: (limited: boolean) => (limited ? limit.mutate(true) : ask('free')),
    confirmation: (
      <ConfirmDialog
        open={asking !== null}
        title={about === 'free' ? m.usage_freeAsk({ name }) : m.usage_resetAsk({ name })}
        description={about === 'free' ? m.usage_freeSays() : m.usage_resetSays()}
        confirmLabel={about === 'free' ? m.usage_freeDo() : m.usage_reset()}
        cancelLabel={commonMessages.action_cancel()}
        pending={reset.isPending || limit.isPending}
        onCancel={() => ask(null)}
        onConfirm={() => (asking === 'free' ? limit.mutate(false) : reset.mutate())}
      />
    ),
  }
}
