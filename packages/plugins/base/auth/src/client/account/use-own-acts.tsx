import { useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import { useApi, useApiMutation, usePageHref } from '@qualy/web-runtime'
import { authApi } from '../api.ts'
import type { Own, OwnWay } from './own.ts'
import { OwnEmailDialog } from './OwnEmailDialog.tsx'
import { OwnPasswordDialog } from './OwnPasswordDialog.tsx'
import { useReauthentication } from './Reauthentication.tsx'
import * as m from '#messages'

/**
 * What the reader may do about their own account, wherever it is offered. What
 * decides who can reach the account asks to be shown first that it is them;
 * what leaves for somewhere else comes back to the page of ways in. `dialogs`
 * is rendered by whoever asks.
 */
export const useOwnActs = (own: Own | undefined) => {
  const api = useApi(authApi)
  const here = usePageHref('auth/account-security')
  const proving = useReauthentication(here)
  const [open, setOpen] = useState<'password' | 'email' | null>(null)
  const verify = useApiMutation({
    mutationFn: () => api.self.createSelfEmailVerification({}),
    onSuccess: () => toast.success(m.account_verificationSent()),
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_EMAIL_MISSING':
          return void toast.error(m.error_emailMissing())
        case 'AUTH_MAIL_NOT_SENT':
          return void toast.error(m.error_mailNotSent())
        case 'USER_NOT_FOUND':
          return void toast.error(m.error_userNotFound())
        default:
          assertNever(error)
      }
    },
  })
  const bind = useApiMutation({
    mutationFn: (way: OwnWay) =>
      api.auth.prepareBinding({ payload: { providerId: way.providerId } }),
    onSuccess: (_answer, way) => {
      const target = new URL(way.bindHref!, window.location.origin)
      if (here !== undefined) target.searchParams.set('returnTo', here)
      // a document navigation by design: the start route answers with a
      // redirect to the other side
      window.location.assign(`${target.pathname}${target.search}`)
    },
    onError: (error, way) => {
      switch (error._tag) {
        case 'AUTH_METHOD_UNAVAILABLE':
          return void toast.error(m.error_methodUnavailable())
        case 'AUTH_FLOW_REJECTED':
          return void toast.error(m.error_flowRejected())
        case 'AUTH_REAUTHENTICATION_REQUIRED':
          return proving.ask(() => bind.mutate(way))
        default:
          assertNever(error)
      }
    },
  })
  const close = () => setOpen(null)
  return {
    /** a password they hold is asked for in the form itself */
    password: () =>
      own?.passwordStatus === 'set'
        ? setOpen('password')
        : proving.ensure(() => setOpen('password')),
    email: () => proving.ensure(() => setOpen('email')),
    verify: () => verify.mutate(),
    bind: (way: OwnWay) => proving.ensure(() => bind.mutate(way)),
    pending: verify.isPending || bind.isPending,
    dialogs: own !== undefined && (
      <>
        <OwnPasswordDialog
          open={open === 'password'}
          held={own.passwordStatus === 'set'}
          onProve={proving.ask}
          onClose={close}
        />
        <OwnEmailDialog
          open={open === 'email'}
          email={own.email}
          onProve={proving.ask}
          onClose={close}
        />
        {proving.dialog}
      </>
    ),
  }
}

export type OwnActs = ReturnType<typeof useOwnActs>
