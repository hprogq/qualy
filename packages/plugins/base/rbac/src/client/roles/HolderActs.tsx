import { useState } from 'react'
import { ConfirmDialog, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { accessApi } from '../api.ts'
import { grantRefusalWords } from '../rules/grant-words.ts'
import type { Role } from '../rules/role-rules.ts'
import { TermField } from './TermField.tsx'
import { useTerm } from './use-term.ts'
import * as m from '#messages'

// What is done with several who hold a role: until when they do, or no longer.

/** until when some roles are held from now on */
export function TermDialog({
  grantIds,
  until = null,
  onDone,
  onClose,
}: {
  grantIds: readonly string[]
  /** until when they are held now, where that is one answer */
  until?: string | null
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(accessApi)
  const term = useTerm('day', until)
  const set = useApiMutation({
    mutationFn: () =>
      api.access.setRoleGrantTerms({
        payload: { grantIds: [...grantIds], validUntil: term.until },
      }),
    onSuccess: async () => {
      toast.success(m.role_dated({ count: grantIds.length }))
      onClose()
      await onDone()
    },
    onError: (error) => {
      toast.error(grantRefusalWords(error))
    },
  })
  return (
    <FormDialog
      open
      title={m.role_date()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={term.missing || term.past || set.isPending}
            onClick={() => set.mutate()}
          >
            {m.save()}
          </Button>
        </>
      }
    >
      <TermField term={term} />
    </FormDialog>
  )
}

export function HolderActs({
  role,
  grantIds,
  asking,
  onDone,
  onClose,
}: {
  role: Role
  grantIds: readonly string[]
  asking: 'date' | 'revoke' | null
  /** the list has to be read anew */
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(accessApi)
  // what is asked stays on the window while it goes away
  const [count, setCount] = useState(grantIds.length)
  if (asking !== null && count !== grantIds.length) setCount(grantIds.length)
  const revoke = useApiMutation({
    mutationFn: () => api.access.takeRolesBack({ payload: { grantIds: [...grantIds] } }),
    onSuccess: async () => {
      toast.success(m.role_revoked({ count: grantIds.length, name: role.name }))
      onClose()
      await onDone()
    },
    onError: (error) => {
      toast.error(grantRefusalWords(error))
      onClose()
    },
  })
  return (
    <>
      {asking === 'date' && <TermDialog grantIds={grantIds} onDone={onDone} onClose={onClose} />}
      <ConfirmDialog
        open={asking === 'revoke'}
        tone="destructive"
        title={m.role_revokeTitle({ name: role.name })}
        description={m.role_revokeSays({ count })}
        confirmLabel={m.role_revoke()}
        cancelLabel={commonMessages.action_cancel()}
        pending={revoke.isPending}
        onCancel={onClose}
        onConfirm={() => revoke.mutate()}
      />
    </>
  )
}
