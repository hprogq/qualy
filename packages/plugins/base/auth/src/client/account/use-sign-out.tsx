import { useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useRunApi, useSessionTransition } from '@qualy/web-runtime'
import { authApi } from '../api.ts'
import * as m from '#messages'

/**
 * Signing out, which is asked about first: the key for it stands where a thumb
 * goes past on its way to others. Only the server can end a session, since its
 * cookie is not this page's to read: a request that failed leaves the reader
 * signed in, and says so.
 */
export function useSignOut() {
  const api = useApi(authApi)
  const run = useRunApi()
  const endSession = useSessionTransition()
  const [asked, setAsked] = useState(false)
  const [ending, setEnding] = useState(false)
  const end = () => {
    setEnding(true)
    void run(api.auth.endSession())
      .then(() => endSession({ destination: { kind: 'page', page: 'auth/login' } }))
      .catch((error: unknown) => {
        setEnding(false)
        setAsked(false)
        toast.error(formatPlatformFailure(error))
      })
  }
  return {
    ask: () => setAsked(true),
    /** for whoever asks to put somewhere that stays while it is answered */
    confirmation: (
      <ConfirmDialog
        open={asked}
        title={m.signOut_title()}
        description={m.signOut_says()}
        confirmLabel={m.action_signOut()}
        cancelLabel={commonMessages.action_cancel()}
        pending={ending}
        onConfirm={end}
        onCancel={() => setAsked(false)}
      />
    ),
  }
}
