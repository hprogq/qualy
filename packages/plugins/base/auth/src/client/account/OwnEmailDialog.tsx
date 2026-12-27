import { type FormEvent, useId, useState } from 'react'
import { Feedback, Field, FormDialog, useSettledCheck } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { authApi } from '../api.ts'
import { emailShaped } from '../iam/users/field-refusals.ts'
import * as m from '#messages'

// The reader's own address. A new one is theirs once the link sent to it is
// followed, and not before.

export function OwnEmailDialog({
  open,
  email,
  onProve,
  onClose,
}: {
  open: boolean
  /** the one there is; null for a first one */
  email: string | null
  /** the server wants to be shown that it is them, after which `next` goes on */
  onProve: (next: () => void) => void
  onClose: () => void
}) {
  const api = useApi(authApi)
  const formId = useId()
  const [next, setNext] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  // an address somebody else holds is the field's to say; the rest the form's
  const [taken, setTaken] = useState(false)
  const shape = useSettledCheck(next, (typed) =>
    emailShaped(typed) ? null : m.person_emailInvalid(),
  )
  const close = () => {
    onClose()
    setNext('')
    setFailure(null)
    setTaken(false)
  }
  const change = useApiMutation({
    mutationFn: () => api.self.createSelfEmailChange({ payload: { newEmail: next } }),
    onMutate: () => setFailure(null),
    onSuccess: () => {
      close()
      toast.success(m.account_changeSent())
    },
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_REAUTHENTICATION_REQUIRED':
          return onProve(() => change.mutate())
        case 'USER_EMAIL_CONFLICT':
          return setTaken(true)
        case 'SYSTEM_ACCOUNT_PROTECTED':
          return setFailure(m.error_systemAccountProtected())
        case 'AUTH_MAIL_NOT_SENT':
          return setFailure(m.error_mailNotSent())
        case 'AUTH_DEMO_ACCOUNT_LOCKED':
          return setFailure(m.error_demoAccountLocked())
        case 'USER_NOT_FOUND':
          return setFailure(m.error_userNotFound())
        default:
          assertNever(error)
      }
    },
  })
  return (
    <FormDialog
      open={open}
      title={email === null ? m.account_emailBind() : m.account_emailChangeTitle()}
      description={email === null ? m.account_emailBindSays() : m.account_changeConsequence()}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={change.isPending || next.trim() === '' || !emailShaped(next)}
          >
            {m.account_sendVerification()}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (!change.isPending && emailShaped(next)) change.mutate()
        }}
      >
        <Field
          label={email === null ? m.users_email() : m.account_newEmail()}
          required
          error={taken ? m.error_userEmailConflict() : shape.error}
        >
          {(id, control) => (
            <Input
              id={id}
              {...control}
              type="email"
              autoComplete="email"
              autoFocus
              value={next}
              onBlur={shape.onBlur}
              onChange={(event) => {
                setNext(event.target.value)
                setTaken(false)
              }}
            />
          )}
        </Field>
        <Feedback message={failure} />
      </form>
    </FormDialog>
  )
}
