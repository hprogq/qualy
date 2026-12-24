import * as stylex from '@stylexjs/stylex'
import { useEffect, useState } from 'react'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { getApiErrorCode } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import * as m from '#messages'
import { accessApi } from '../api.ts'
import type { RoleRow } from './model.ts'
import { sayRoleFailure } from './refusals.ts'
import { useAccessRefresh } from './use-role-writes.ts'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
})

/** what a role is called, and what it is for */
export function RenameDialog({
  role,
  open,
  onClose,
}: {
  role: RoleRow
  open: boolean
  onClose: () => void
}) {
  const api = useApi(accessApi)
  const refresh = useAccessRefresh()
  const [name, setName] = useState(role.name)
  const [description, setDescription] = useState(role.description ?? '')
  // what a rename was refused for is said in its dialog, not behind it: a
  // name another role has under the name, anything else above the fields
  const [refusal, setRefusal] = useState<{
    readonly taken: boolean
    readonly said: string
  } | null>(null)
  useEffect(() => {
    setName(role.name)
    setDescription(role.description ?? '')
  }, [role])
  const close = () => {
    onClose()
    setRefusal(null)
  }
  const save = useApiMutation({
    mutationFn: () =>
      api.access.updateRole({
        params: { roleId: role.id },
        payload: {
          version: role.version,
          name,
          description: description.trim() === '' ? null : description,
        },
      }),
    onMutate: () => setRefusal(null),
    onSuccess: async () => {
      onClose()
      await refresh()
    },
    onError: (error) =>
      setRefusal({
        taken: getApiErrorCode(error) === 'ROLE_CONFLICT',
        said: sayRoleFailure(error),
      }),
  })
  return (
    <FormDialog
      open={open}
      title={m.action_rename()}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" form="rename-role" disabled={save.isPending || name.trim() === ''}>
            {m.action_save()}
          </Button>
        </>
      }
    >
      <Feedback message={refusal?.taken === false ? refusal.said : null} />
      <form
        id="rename-role"
        {...stylex.props(styles.form)}
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(undefined)
        }}
      >
        <Field
          label={m.field_name()}
          required
          error={refusal?.taken === true ? refusal.said : null}
        >
          {(id, control) => (
            <Input
              id={id}
              {...control}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                if (refusal?.taken === true) setRefusal(null)
              }}
            />
          )}
        </Field>
        <Field label={m.field_description()}>
          {(id) => (
            <Input
              id={id}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
      </form>
    </FormDialog>
  )
}
