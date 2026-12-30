import { useRef, useState, type FormEvent } from 'react'
import * as stylex from '@stylexjs/stylex'
import { assertNever, formatPlatformFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import { authApi } from '../api.ts'
import { doorstep } from '../password/form-styles.ts'
import { NewPasswordFields } from '../password/NewPassword.tsx'
import { useNewPassword, type PasswordRule } from '../password/use-new-password.ts'
import { PAUSE_MS, useHold } from './hold.ts'
import { pageStyles } from './page-styles.ts'
import { BackButton } from './parts.tsx'
import * as m from '#messages'

// The password was right, and was set by an administrator for one sign-in:
// the person puts their own in its place here, and is in. The ticket is what
// the door answered with; it lives in this page and nowhere in its address.

export default function Renewal({
  ticket,
  rule,
  onBack,
  onAuthenticated,
}: {
  ticket: string
  rule: PasswordRule
  onBack: () => void
  onAuthenticated: () => void
}) {
  const api = useApi(authApi)
  const run = useRunApi({ recoverSession: false })
  const fresh = useNewPassword({
    rule,
    scope: ['renewal', ticket],
    assess: (secret) =>
      run(api.auth.createCredentialRenewalAssessment({ payload: { ticket, secret } })).then(
        (answer) => answer.checks,
      ),
  })
  const [failure, setFailure] = useState<string | null>(null)
  const sending = useRef(false)
  const { held, hold } = useHold()
  const renew = useApiMutation(
    {
      mutationFn: () =>
        api.auth.createCredentialRenewal({ payload: { ticket, secret: fresh.password } }),
      onMutate: () => setFailure(null),
      // signed in, the key stays pressed until the next page takes its place
      onSuccess: onAuthenticated,
      onRateLimited: ({ retryAfterSeconds }) => {
        hold(retryAfterSeconds * 1000)
        setFailure(formatPlatformFailure({ _tag: 'TOO_MANY_ATTEMPTS', retryAfterSeconds }))
      },
      onError: (error) => {
        hold(PAUSE_MS)
        switch (error._tag) {
          case 'AUTH_BINDING_CREDENTIAL_INVALID':
            // said by the list under the field
            return fresh.refuse()
          case 'AUTH_CREDENTIAL_UNCHANGED':
            return setFailure(m.renewal_unchanged())
          case 'AUTH_FLOW_REJECTED':
            return setFailure(m.renewal_expired())
          default:
            assertNever(error)
        }
      },
      onSettled: () => {
        sending.current = false
      },
    },
    { recoverSession: false },
  )
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!fresh.ready() || sending.current || held) return
    sending.current = true
    renew.mutate()
  }
  return (
    <div data-testid="sign-in-renewal" {...stylex.props(doorstep.panel)}>
      <BackButton label={m.login_back()} onClick={onBack} />
      <h1 {...stylex.props(pageStyles.title, pageStyles.underBack)}>{m.reset_setTitle()}</h1>
      <p {...stylex.props(doorstep.hint)}>{m.renewal_hint()}</p>
      <form {...stylex.props(doorstep.form)} noValidate onSubmit={submit}>
        <NewPasswordFields of={fresh} />
        {failure !== null && (
          <p role="alert" {...stylex.props(doorstep.refusal)}>
            {failure}
          </p>
        )}
        <button
          type="submit"
          disabled={renew.isPending || renew.isSuccess || held}
          {...stylex.props(doorstep.primary)}
        >
          {(renew.isPending || renew.isSuccess ? m.renewal_submitting : m.renewal_submit)()}
        </button>
      </form>
    </div>
  )
}
