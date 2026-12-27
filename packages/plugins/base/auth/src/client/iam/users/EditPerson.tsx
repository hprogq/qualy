import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Feedback, Field, FormDialog, useSettledCheck } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { needsReauthentication, useReauthentication } from '../../account/Reauthentication.tsx'
import { authApi } from '../../api.ts'
import { updateRefusalWords } from './change/words.ts'
import { emailShaped, type PersonField, refusedField } from './field-refusals.ts'
import type { PeopleFrame, PersonDetail } from './frame.ts'
import * as m from '#messages'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 18 },
})

/** what somebody is called and known by */
export function EditPerson({
  detail,
  frame,
  focus = 'name',
  onSaved,
  onClose,
}: {
  detail: PersonDetail
  frame: PeopleFrame
  /** the field it was opened for */
  focus?: 'name' | PersonField
  onSaved: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(authApi)
  const listed = useList()
  const number = useTerm(authTerms.businessNumber)
  const { user, accountManageable } = detail
  const [name, setName] = useState(user.displayName)
  const [no, setNo] = useState(user.businessNo ?? '')
  const [email, setEmail] = useState(user.email ?? '')
  const [taken, setTaken] = useState<{ field: PersonField; said: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const shape = useSettledCheck(email, (next) =>
    emailShaped(next) ? null : m.person_emailInvalid(),
  )
  // one's own address and number move only after the session shows it is its owner's
  const reauthentication = useReauthentication(undefined)
  const typed = { name: name.trim(), no: no.trim(), email: email.trim() }
  const changes = {
    ...(typed.name === user.displayName ? {} : { displayName: typed.name }),
    ...(!accountManageable || typed.no === (user.businessNo ?? '')
      ? {}
      : { businessNo: typed.no === '' ? null : typed.no }),
    ...(!accountManageable || typed.email.toLowerCase() === (user.email ?? '')
      ? {}
      : { email: typed.email === '' ? null : typed.email }),
  }
  const save = useApiMutation({
    mutationFn: () =>
      api.identity.updateUser({
        params: { userId: user.id },
        payload: { version: user.version, ...changes },
      }),
    onMutate: () => {
      setTaken(null)
      setProblem(null)
    },
    onSuccess: async () => {
      toast.success(m.feedback_saved())
      onClose()
      await onSaved()
    },
    onError: (error) => {
      if (needsReauthentication(error)) return reauthentication.ask(() => save.mutate())
      const said = updateRefusalWords(error)
      const field = refusedField(error)
      if (field === undefined) setProblem(said)
      else setTaken({ field, said })
    },
  })
  const doors = frame.ways.filter(
    (way) => way.by === 'businessNo' && (way.takes?.includes(user.userType.id) ?? true),
  )
  const ready =
    typed.name !== '' && emailShaped(email) && Object.keys(changes).length > 0 && !save.isPending
  return (
    <>
      <FormDialog
        open
        title={m.edit_title()}
        onClose={onClose}
        footer={
          <>
            <Button variant="outline" onClick={onClose}>
              {commonMessages.action_cancel()}
            </Button>
            <Button type="submit" form="edit-person" disabled={!ready}>
              {m.action_save()}
            </Button>
          </>
        }
      >
        <form
          id="edit-person"
          {...stylex.props(styles.form)}
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) save.mutate()
          }}
        >
          <Feedback message={problem} />
          <Field label={m.field_personName()} required>
            {(id, control) => (
              <Input
                id={id}
                {...control}
                autoFocus={focus === 'name'}
                autoComplete="off"
                name="person-name"
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            )}
          </Field>
          {accountManageable && (
            <>
              <Field
                label={number}
                {...(doors.length === 0
                  ? {}
                  : {
                      hint: m.edit_numberHint({
                        names: listed(doors.map((way) => way.name)),
                        number,
                      }),
                    })}
                error={taken?.field === 'businessNo' ? taken.said : undefined}
              >
                {(id, control) => (
                  <Input
                    id={id}
                    {...control}
                    autoFocus={focus === 'businessNo'}
                    autoComplete="off"
                    name="person-number"
                    value={no}
                    onChange={(event) => {
                      setNo(event.currentTarget.value)
                      if (taken?.field === 'businessNo') setTaken(null)
                    }}
                  />
                )}
              </Field>
              <Field
                label={m.users_email()}
                {...(user.email === null ? {} : { hint: m.edit_emailHint() })}
                error={taken?.field === 'email' ? taken.said : (shape.error ?? undefined)}
              >
                {(id, control) => (
                  <Input
                    id={id}
                    {...control}
                    type="email"
                    autoFocus={focus === 'email'}
                    autoComplete="off"
                    name="person-email"
                    value={email}
                    onBlur={shape.onBlur}
                    onChange={(event) => {
                      setEmail(event.currentTarget.value)
                      if (taken?.field === 'email') setTaken(null)
                    }}
                  />
                )}
              </Field>
            </>
          )}
        </form>
      </FormDialog>
      {reauthentication.dialog}
    </>
  )
}
