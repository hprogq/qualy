import { useState } from 'react'
import { ConfirmDialog, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { accessApi } from '../api.ts'
import { roleRefusalWords } from '../rules/refusal-words.ts'
import { isKept, type Role, type RoleRules } from '../rules/role-rules.ts'
import { NewRole } from './NewRole.tsx'
import type { Standing } from './use-standing.ts'
import * as m from '#messages'

// What may be done with a role itself: other words for it, a copy of it, no
// more of it given, taking it out of use, or its removal.

function Rename({
  role,
  refresh,
  onClose,
}: {
  role: Role
  refresh: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(accessApi)
  const [name, setName] = useState(role.name)
  const [description, setDescription] = useState(role.description ?? '')
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const says = description.trim() === '' ? null : description.trim()
  const save = useApiMutation({
    mutationFn: () =>
      api.access.updateRole({
        params: { roleId: role.id },
        payload: { version: role.version, name: words, description: says },
      }),
    onSuccess: () => {
      toast.success(m.role_saved())
      onClose()
    },
    onError: (error) => {
      if (error._tag === 'ROLE_CONFLICT') setTaken(words)
      else toast.error(roleRefusalWords(error))
    },
    onSettled: refresh,
  })
  const changed = words !== role.name || says !== role.description
  return (
    <FormDialog
      open
      title={m.role_rename()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={words === '' || !changed || save.isPending}
            onClick={() => save.mutate()}
          >
            {m.save()}
          </Button>
        </>
      }
    >
      <Field
        label={m.role_name()}
        required
        {...(taken !== null && taken === words ? { error: m.error_roleConflict() } : {})}
      >
        {(id) => (
          <Input
            id={id}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        )}
      </Field>
      <Field label={m.role_description()}>
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            value={description}
            maxLength={500}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
        )}
      </Field>
    </FormDialog>
  )
}

export function RoleActs({
  role,
  rules,
  standing,
  refresh,
  onOpen,
  onGone,
}: {
  role: Role
  rules: RoleRules
  standing: Standing
  refresh: () => Promise<unknown>
  onOpen: (roleId: string) => void
  onGone: () => void
}) {
  const api = useApi(accessApi)
  const [asking, setAsking] = useState<'rename' | 'copy' | 'disable' | 'delete' | null>(null)
  const close = () => setAsking(null)
  const remove = useApiMutation({
    mutationFn: () =>
      api.access.deleteRole({
        params: { roleId: role.id },
        query: { version: String(role.version) },
      }),
    onSuccess: async () => {
      toast.success(m.role_deleted({ name: role.name }))
      onGone()
      await refresh()
    },
    onError: async (error) => {
      toast.error(roleRefusalWords(error))
      close()
      await refresh()
    },
  })
  const kept = isKept(role)
  return (
    <>
      <MoreMenu
        outlined
        testId="role-more"
        label={m.role_more({ name: role.name })}
        groups={[
          [
            { name: m.role_rename(), onAct: () => setAsking('rename') },
            !kept && { name: m.role_copy(), onAct: () => setAsking('copy') },
          ],
          [
            !kept &&
              role.status === 'active' && {
                name: role.assignable ? m.audit_closed() : m.audit_opened(),
                onAct: () => standing.setAssignable(!role.assignable),
              },
            !kept &&
              role.status !== 'draft' && {
                name: role.status === 'active' ? m.role_disable() : m.role_enableAgain(),
                onAct: () =>
                  role.status === 'active' ? setAsking('disable') : standing.setStatus('active'),
              },
            // one that was ever given keeps its record, and is put out of use instead
            !kept &&
              !role.everGranted && {
                name: m.action_delete(),
                danger: true,
                onAct: () => setAsking('delete'),
              },
          ],
        ]}
      />
      {asking === 'rename' && <Rename role={role} refresh={refresh} onClose={close} />}
      {asking === 'copy' && (
        <NewRole
          rules={rules}
          after={role}
          kind={role.kind}
          refresh={refresh}
          onMade={onOpen}
          onClose={close}
        />
      )}
      <ConfirmDialog
        open={asking === 'disable'}
        title={m.role_disableTitle({ name: role.name })}
        description={
          role.people === 0 ? m.role_disableNobody() : m.role_disableSays({ count: role.people })
        }
        confirmLabel={m.role_disable()}
        cancelLabel={commonMessages.action_cancel()}
        pending={standing.isPending}
        onCancel={close}
        onConfirm={() => standing.setStatus('disabled', close)}
      />
      <ConfirmDialog
        open={asking === 'delete'}
        tone="destructive"
        title={m.role_deleteTitle({ name: role.name })}
        description={m.role_deleteSays()}
        confirmLabel={m.action_delete()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        onCancel={close}
        onConfirm={() => remove.mutate()}
      />
    </>
  )
}
