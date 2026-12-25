import { type ReactNode, useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import * as m from '#messages'
import { assessmentApi } from '../api.ts'
import { sayEntryFailure } from '../entry/refusals.ts'

/** an ask somebody means to take back, and whose claim it is about */
export interface TakenAsk {
  readonly requestId: string
  readonly participantName: string
  readonly called: string
}

/**
 * Taking an ask back, confirmed first: whoever was asked may already be at
 * it. The claim goes back among those that wait for a reviewer.
 */
export const useTakeBack = (
  onTaken: () => void,
): {
  readonly pending: boolean
  readonly ask: (ask: TakenAsk) => void
  readonly dialog: ReactNode
} => {
  const api = useApi(assessmentApi)
  const [asked, setAsked] = useState<TakenAsk | null>(null)
  const taking = useApiMutation({
    mutationFn: (requestId: string) =>
      api.assessment.cancelSupplement({ params: { requestId }, payload: { status: 'cancelled' } }),
    onSuccess: () => toast.success(m.queue_takenBack()),
    onError: (error) => toast.error(sayEntryFailure(error, { formatError })),
    onSettled: () => {
      setAsked(null)
      onTaken()
    },
  })
  return {
    pending: taking.isPending,
    ask: setAsked,
    dialog: (
      <ConfirmDialog
        open={asked !== null}
        title={m.queue_takeBackTitle()}
        description={
          asked === null
            ? ''
            : m.queue_takeBackSays({ name: asked.participantName, claim: asked.called })
        }
        confirmLabel={m.queue_takeBackConfirm()}
        cancelLabel={commonMessages.action_cancel()}
        pending={taking.isPending}
        onCancel={() => setAsked(null)}
        onConfirm={() => {
          if (asked !== null) taking.mutate(asked.requestId)
        }}
      />
    ),
  }
}
