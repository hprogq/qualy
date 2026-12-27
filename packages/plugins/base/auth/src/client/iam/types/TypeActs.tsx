import { useState } from 'react'
import { ConfirmDialog, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, usePageHref, usePageNavigate } from '@qualy/web-runtime'
import { authApi } from '../../api.ts'
import { peopleWho } from '../people-address.ts'
import { typeRefusalWords } from './refusal-words.ts'
import type { UserType } from './type-rules.ts'
import * as m from '#messages'

// What may be done with a kind of person itself: other words for it, taking it
// out of service, or its removal. The last two wait until nobody is of it.

function Rename({
  type,
  open,
  refresh,
  onClose,
}: {
  type: UserType
  open: boolean
  refresh: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(authApi)
  const [name, setName] = useState(type.name)
  const [description, setDescription] = useState(type.description ?? '')
  const [taken, setTaken] = useState<string | null>(null)
  const words = name.trim()
  const says = description.trim() === '' ? null : description.trim()
  const save = useApiMutation({
    mutationFn: () =>
      api.identity.updateUserType({
        params: { userTypeId: type.id },
        payload: { version: type.version, name: words, description: says },
      }),
    onSuccess: () => {
      toast.success(m.types_saved())
      onClose()
    },
    onError: (error) => {
      if (error._tag === 'USER_TYPE_CONFLICT') setTaken(words)
      else toast.error(typeRefusalWords(error))
    },
    onSettled: refresh,
  })
  const ready =
    words !== '' && (words !== type.name || says !== type.description) && !save.isPending
  return (
    <FormDialog
      open={open}
      title={m.types_rename()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={!ready} onClick={() => save.mutate()}>
            {m.save()}
          </Button>
        </>
      }
    >
      <Field
        label={m.types_name()}
        required
        {...(taken !== null && taken === words ? { error: m.error_userTypeConflict() } : {})}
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
      <Field label={m.types_description()}>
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

export function TypeActs({
  type,
  refresh,
  onGone,
}: {
  type: UserType
  refresh: () => Promise<unknown>
  onGone: () => void
}) {
  const api = useApi(authApi)
  const go = usePageNavigate()
  const reaches = usePageHref('auth/users') !== undefined
  const [asking, setAsking] = useState<'rename' | 'disable' | 'delete' | null>(null)
  const close = () => setAsking(null)
  const params = { userTypeId: type.id }
  const stand = useApiMutation({
    mutationFn: (status: 'active' | 'disabled') =>
      api.identity.setUserTypeStatus({ params, payload: { status, version: type.version } }),
    onSuccess: (_, status) => {
      toast.success(
        status === 'active'
          ? m.types_enabled({ name: type.name })
          : m.types_disabled({ name: type.name }),
      )
      close()
    },
    onError: (error) => {
      toast.error(typeRefusalWords(error))
      close()
    },
    onSettled: refresh,
  })
  const remove = useApiMutation({
    mutationFn: () =>
      api.identity.deleteUserType({ params, query: { version: String(type.version) } }),
    onSuccess: async () => {
      toast.success(m.types_deleted({ name: type.name }))
      onGone()
      await refresh()
    },
    onError: async (error) => {
      toast.error(typeRefusalWords(error))
      close()
      await refresh()
    },
  })
  const held = type.userCount > 0
  const ask = asking === 'disable' || asking === 'delete' ? asking : null
  const seePeople = () => {
    close()
    go('auth/users', { search: peopleWho({ type: type.id }) })
  }
  return (
    <>
      <MoreMenu
        outlined
        testId="user-type-more"
        label={m.types_more({ name: type.name })}
        groups={[
          [{ name: m.types_rename(), onAct: () => setAsking('rename') }],
          [
            type.status === 'active'
              ? { name: m.types_disable(), onAct: () => setAsking('disable') }
              : { name: m.types_enable(), onAct: () => stand.mutate('active') },
            { name: m.types_delete(), danger: true, onAct: () => setAsking('delete') },
          ],
        ]}
      />
      <Rename
        key={`${type.name}${type.description ?? ''}`}
        type={type}
        open={asking === 'rename'}
        refresh={refresh}
        onClose={close}
      />
      {held ? (
        // nobody loses what they are by the way: the people come first
        <ConfirmDialog
          open={ask !== null}
          title={
            ask === 'delete'
              ? m.types_cannotDelete({ name: type.name })
              : m.types_cannotDisable({ name: type.name })
          }
          description={m.types_heldBy({ count: type.userCount })}
          confirmLabel={reaches ? m.types_seePeople() : commonMessages.action_close()}
          cancelLabel={commonMessages.action_cancel()}
          onConfirm={reaches ? seePeople : close}
          onCancel={close}
        />
      ) : (
        <ConfirmDialog
          open={ask !== null}
          {...(ask === 'delete' ? { tone: 'destructive' as const } : {})}
          title={
            ask === 'delete'
              ? m.types_deleteTitle({ name: type.name })
              : m.types_disableTitle({ name: type.name })
          }
          description={ask === 'delete' ? m.types_deleteSays() : m.types_disableSays()}
          confirmLabel={ask === 'delete' ? m.types_delete() : m.types_disable()}
          cancelLabel={commonMessages.action_cancel()}
          pending={stand.isPending || remove.isPending}
          onConfirm={() => (ask === 'delete' ? remove.mutate() : stand.mutate('disabled'))}
          onCancel={close}
        />
      )}
    </>
  )
}
