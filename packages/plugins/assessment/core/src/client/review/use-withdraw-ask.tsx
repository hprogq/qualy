import { useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import * as m from '#messages'
import { assessmentApi } from '../api.ts'
import { sayEntryFailure } from '../entry/refusals.ts'

/**
 * Taking an ask back, confirmed first: the other person may already be
 * answering it. The round returns to the queue as it stood.
 */
export const useWithdrawAsk = (refresh: () => void) => {
  const api = useApi(assessmentApi)
  const [asked, setAsked] = useState<string | null>(null)
  const withdraw = useApiMutation({
    mutationFn: (requestId: string) =>
      api.assessment.cancelSupplement({
        params: { requestId },
        payload: { status: 'cancelled' },
      }),
    onSuccess: () => {
      toast.success(m.supplement_withdrawn())
      refresh()
    },
    onError: (error) => toast.error(sayEntryFailure(error, { formatError })),
  })
  return {
    pending: withdraw.isPending,
    ask: setAsked,
    dialog: (
      <ConfirmDialog
        open={asked !== null}
        tone="destructive"
        title={m.supplement_withdrawConfirm()}
        description={m.supplement_withdrawConfirmHint()}
        confirmLabel={m.supplement_withdraw()}
        cancelLabel={commonMessages.action_cancel()}
        pending={withdraw.isPending}
        onCancel={() => setAsked(null)}
        onConfirm={() => {
          setAsked(null)
          if (asked !== null) withdraw.mutate(asked)
        }}
      />
    ),
  }
}
