import { type FormEvent, useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { usePasswordChecks } from '../password/checks.ts'
import { PasswordChecklist } from '../password/PasswordChecklist.tsx'
import * as m from '#messages'

// The reader's own password: changed with the one they have, or a first one
// set by somebody who has just shown that it is them.

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 14 },
})

export function OwnPasswordDialog({
  open,
  held,
  onProve,
  onClose,
}: {
  open: boolean
  /** they have one already, and are asked for it */
  held: boolean
  /** the server wants to be shown that it is them, after which `next` goes on */
  onProve: (next: () => void) => void
  onClose: () => void
}) {
  const api = useApi(authApi)
  const run = useRunApi()
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const formId = useId()
  const [current, setCurrent] = useState('')
  const [fresh, setFresh] = useState('')
  const [again, setAgain] = useState('')
  // said in red once a press found something wrong, for as long as it is
  const [refused, setRefused] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const rule =
    useQuery({ ...query.auth.listLoginMethods.queryOptions(), enabled: open }).data?.passwordRule ??
    null
  const checks = usePasswordChecks({
    password: fresh,
    min: rule?.minLength ?? 0,
    max: rule?.maxLength ?? Number.POSITIVE_INFINITY,
    scope: ['self'],
    assess: (typed) =>
      run(api.self.createSelfPasswordAssessment({ payload: { password: typed } })).then(
        (answer) => answer.checks,
      ),
  })
  const close = () => {
    onClose()
    setCurrent('')
    setFresh('')
    setAgain('')
    setRefused(false)
    setFailure(null)
  }
  const save = useApiMutation({
    mutationFn: () =>
      api.self.putSelfPassword({
        payload: { newPassword: fresh, ...(held ? { currentPassword: current } : {}) },
      }),
    onMutate: () => setFailure(null),
    onSuccess: async () => {
      close()
      toast.success(m.account_passwordChanged())
      await queries.invalidateQueries({ queryKey: query.self.key() })
    },
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_BINDING_CREDENTIAL_INVALID':
          return setRefused(true)
        case 'AUTH_REAUTHENTICATION_REQUIRED':
          return onProve(() => save.mutate())
        case 'AUTH_PASSWORD_INCORRECT':
          return setFailure(m.error_passwordIncorrect())
        case 'AUTH_EMAIL_UNVERIFIED':
          return setFailure(m.error_emailUnverified())
        case 'AUTH_PASSWORD_UNAVAILABLE':
          return setFailure(m.error_passwordUnavailable())
        case 'AUTH_DEMO_ACCOUNT_LOCKED':
          return setFailure(m.error_demoAccountLocked())
        case 'USER_NOT_FOUND':
          return setFailure(m.error_userNotFound())
        default:
          assertNever(error)
      }
    },
  })
  const act = held ? m.account_passwordChange() : m.account_passwordSet()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!checks.passable) return setRefused(true)
    if (fresh !== again) return setFailure(m.reset_mismatch())
    if (!save.isPending) save.mutate()
  }
  const secret = (
    name: string,
    value: string,
    set: (next: string) => void,
    more: { readonly current?: boolean; readonly first?: boolean } = {},
  ) => (
    <Field label={name} required>
      {(id, control) => (
        <Input
          id={id}
          {...control}
          type="password"
          autoComplete={more.current === true ? 'current-password' : 'new-password'}
          autoFocus={more.first === true}
          value={value}
          onChange={(event) => set(event.target.value)}
        />
      )}
    </Field>
  )
  return (
    <FormDialog
      open={open}
      title={act}
      description={held ? m.account_passwordSays() : undefined}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={save.isPending || !fresh || !again || (held && !current)}
          >
            {act}
          </Button>
        </>
      }
    >
      <form id={formId} {...stylex.props(styles.form)} onSubmit={submit}>
        {held &&
          secret(m.account_currentPassword(), current, setCurrent, { current: true, first: true })}
        {secret(m.reset_newPassword(), fresh, setFresh, { first: !held })}
        {rule !== null && (
          <PasswordChecklist
            checks={checks}
            password={fresh}
            min={rule.minLength}
            refused={refused}
          />
        )}
        {secret(m.reset_confirmPassword(), again, setAgain)}
        <Feedback message={failure} />
      </form>
    </FormDialog>
  )
}
